/**
 * A streaming ZIP writer. Files are stored without compression (photos and
 * videos are already compressed), so the archive's exact size is known before
 * it is written and no file has to be held in memory.
 *
 * Each file is followed by a data descriptor holding its CRC-32, which is
 * computed as the file streams through. ZIP64 records are added only when the
 * archive grows past 4 GiB; each file must be smaller than 4 GiB.
 */

export interface ZipEntry {
	/** Path inside the archive, with `/` between folders. */
	name: string;
	/** Exact size in bytes. */
	size: number;
	modified: Date;
	open: () => Promise<ReadableStream<Uint8Array>>;
}

const LOCAL_HEADER = 30;
const DATA_DESCRIPTOR = 16;
const CENTRAL_HEADER = 46;
const ZIP64_OFFSET_EXTRA = 12;
const ZIP64_END = 56;
const ZIP64_LOCATOR = 20;
const END = 22;
const MAX_32 = 0xffffffff;
const MAX_16 = 0xffff;
/** Bit 3: sizes and CRC follow the data. Bit 11: names are UTF-8. */
const FLAGS = 0x0808;

// CRC-32 (IEEE), slicing by 8 bytes at a time.
const CRC_TABLE = new Uint32Array(256 * 8);
for (let n = 0; n < 256; n++) {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	CRC_TABLE[n] = c;
}
for (let n = 0; n < 256; n++) {
	for (let slice = 1; slice < 8; slice++) {
		const previous = CRC_TABLE[(slice - 1) * 256 + n];
		CRC_TABLE[slice * 256 + n] = (previous >>> 8) ^ CRC_TABLE[previous & 0xff];
	}
}

/** Continues a CRC-32 over more data. Start with 0. */
export function crc32(crc: number, data: Uint8Array): number {
	const t = CRC_TABLE;
	let c = ~crc;
	let i = 0;
	const end8 = data.length - (data.length % 8);
	while (i < end8) {
		const one = c ^ (data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24));
		c =
			t[1792 + (one & 0xff)] ^
			t[1536 + ((one >>> 8) & 0xff)] ^
			t[1280 + ((one >>> 16) & 0xff)] ^
			t[1024 + (one >>> 24)] ^
			t[768 + data[i + 4]] ^
			t[512 + data[i + 5]] ^
			t[256 + data[i + 6]] ^
			t[data[i + 7]];
		i += 8;
	}
	while (i < data.length) c = t[(c ^ data[i++]) & 0xff] ^ (c >>> 8);
	return ~c >>> 0;
}

/** MS-DOS date and time fields (UTC, 2-second precision, 1980–2107). */
function dosDateTime(date: Date): { time: number; date: number } {
	const year = Math.min(Math.max(date.getUTCFullYear(), 1980), 2107);
	return {
		time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1),
		date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate()
	};
}

const encoder = new TextEncoder();

/** Returns the archive as a stream, and its exact size in bytes. */
export function zip(entries: ZipEntry[]): { stream: ReadableStream<Uint8Array>; size: number } {
	let offset = 0;
	const planned = entries.map((entry) => {
		if (entry.size >= MAX_32) throw new Error(`${entry.name} is too large for this ZIP writer.`);
		const name = encoder.encode(entry.name);
		const plan = { entry, name, offset, crc: 0, ...dosDateTime(entry.modified) };
		offset += LOCAL_HEADER + name.length + entry.size + DATA_DESCRIPTOR;
		return plan;
	});

	const centralOffset = offset;
	const centralSize = planned.reduce(
		(sum, plan) =>
			sum + CENTRAL_HEADER + plan.name.length + (plan.offset >= MAX_32 ? ZIP64_OFFSET_EXTRA : 0),
		0
	);
	const zip64 = centralOffset >= MAX_32 || centralSize >= MAX_32 || planned.length >= MAX_16;
	const size = centralOffset + centralSize + (zip64 ? ZIP64_END + ZIP64_LOCATOR : 0) + END;

	async function* chunks(): AsyncGenerator<Uint8Array> {
		for (const plan of planned) {
			const header = new DataView(new ArrayBuffer(LOCAL_HEADER));
			header.setUint32(0, 0x04034b50, true);
			header.setUint16(4, 20, true); // version needed: 2.0
			header.setUint16(6, FLAGS, true);
			header.setUint16(8, 0, true); // stored
			header.setUint16(10, plan.time, true);
			header.setUint16(12, plan.date, true);
			// CRC and sizes (14–25) stay zero; they are in the data descriptor.
			header.setUint16(26, plan.name.length, true);
			header.setUint16(28, 0, true);
			yield new Uint8Array(header.buffer);
			yield plan.name;

			const reader = (await plan.entry.open()).getReader();
			let crc = 0;
			let written = 0;
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				crc = crc32(crc, value);
				written += value.length;
				yield value;
			}
			if (written !== plan.entry.size) {
				throw new Error(`${plan.entry.name} was ${written} bytes, not ${plan.entry.size}.`);
			}
			plan.crc = crc;

			const descriptor = new DataView(new ArrayBuffer(DATA_DESCRIPTOR));
			descriptor.setUint32(0, 0x08074b50, true);
			descriptor.setUint32(4, crc, true);
			descriptor.setUint32(8, plan.entry.size, true);
			descriptor.setUint32(12, plan.entry.size, true);
			yield new Uint8Array(descriptor.buffer);
		}

		for (const plan of planned) {
			const needsZip64 = plan.offset >= MAX_32;
			const extra = needsZip64 ? ZIP64_OFFSET_EXTRA : 0;
			const central = new DataView(new ArrayBuffer(CENTRAL_HEADER + plan.name.length + extra));
			central.setUint32(0, 0x02014b50, true);
			central.setUint16(4, 45, true); // made by: 4.5
			central.setUint16(6, needsZip64 ? 45 : 20, true);
			central.setUint16(8, FLAGS, true);
			central.setUint16(10, 0, true);
			central.setUint16(12, plan.time, true);
			central.setUint16(14, plan.date, true);
			central.setUint32(16, plan.crc, true);
			central.setUint32(20, plan.entry.size, true);
			central.setUint32(24, plan.entry.size, true);
			central.setUint16(28, plan.name.length, true);
			central.setUint16(30, extra, true);
			// Comment length, disk number, and attributes (32–41) stay zero.
			central.setUint32(42, needsZip64 ? MAX_32 : plan.offset, true);
			new Uint8Array(central.buffer).set(plan.name, CENTRAL_HEADER);
			if (needsZip64) {
				const at = CENTRAL_HEADER + plan.name.length;
				central.setUint16(at, 0x0001, true);
				central.setUint16(at + 2, 8, true);
				central.setBigUint64(at + 4, BigInt(plan.offset), true);
			}
			yield new Uint8Array(central.buffer);
		}

		const count = planned.length;
		if (zip64) {
			const record = new DataView(new ArrayBuffer(ZIP64_END + ZIP64_LOCATOR));
			record.setUint32(0, 0x06064b50, true);
			record.setBigUint64(4, BigInt(ZIP64_END - 12), true);
			record.setUint16(12, 45, true);
			record.setUint16(14, 45, true);
			// Disk numbers (16–23) stay zero.
			record.setBigUint64(24, BigInt(count), true);
			record.setBigUint64(32, BigInt(count), true);
			record.setBigUint64(40, BigInt(centralSize), true);
			record.setBigUint64(48, BigInt(centralOffset), true);
			record.setUint32(ZIP64_END, 0x07064b50, true);
			record.setUint32(ZIP64_END + 4, 0, true);
			record.setBigUint64(ZIP64_END + 8, BigInt(centralOffset + centralSize), true);
			record.setUint32(ZIP64_END + 16, 1, true);
			yield new Uint8Array(record.buffer);
		}

		const end = new DataView(new ArrayBuffer(END));
		end.setUint32(0, 0x06054b50, true);
		end.setUint16(8, Math.min(count, MAX_16), true);
		end.setUint16(10, Math.min(count, MAX_16), true);
		end.setUint32(12, Math.min(centralSize, MAX_32), true);
		end.setUint32(16, Math.min(centralOffset, MAX_32), true);
		yield new Uint8Array(end.buffer);
	}

	const iterator = chunks();
	const stream = new ReadableStream<Uint8Array>({
		async pull(controller) {
			const { done, value } = await iterator.next();
			if (done) controller.close();
			else controller.enqueue(value);
		},
		async cancel() {
			await iterator.return(undefined);
		}
	});
	return { stream, size };
}

/** Makes a name safe to use as a file or folder name on any system. */
export function safeName(name: string, fallback: string): string {
	const cleaned = name
		.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
		.trim()
		.replace(/^\.+/, '')
		.replace(/[. ]+$/, '')
		.slice(0, 120);
	return cleaned || fallback;
}

/**
 * Returns `name`, or `name (2)`, `name (3)`, … so it is not in `taken`
 * (case-insensitive). For files, the number goes before the extension.
 */
export function uniqueName(name: string, taken: Set<string>, isFile = true): string {
	const dot = isFile ? name.lastIndexOf('.') : -1;
	const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
	let candidate = name;
	for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${extension}`;
	taken.add(candidate.toLowerCase());
	return candidate;
}
