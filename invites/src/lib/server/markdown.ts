import MarkdownIt from 'markdown-it';

/**
 * Markdown for the event's notes on the guest RSVP page only. Everywhere else
 * (admin pages, link previews, calendar files and emails) shows the text as
 * written.
 *
 * - Raw HTML is escaped, not rendered, and links with unsafe schemes such as
 *   javascript: are refused (markdown-it's defaults).
 * - A single line break stays a line break, as the notes were written before
 *   they were Markdown.
 * - Bare URLs become links. Links open in a new tab, so a half-filled response
 *   form is not lost.
 */
const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true, typographer: false });

const renderToken = markdown.renderer.renderToken.bind(markdown.renderer);
markdown.renderer.rules.link_open = (tokens, index, options) => {
	tokens[index].attrSet('target', '_blank');
	tokens[index].attrSet('rel', 'noopener noreferrer');
	return renderToken(tokens, index, options);
};

/** Renders Markdown to HTML, or null for empty text. */
export function renderMarkdown(text: string | null): string | null {
	return text?.trim() ? markdown.render(text) : null;
}
