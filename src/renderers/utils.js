const { getBlockType } = wp.blocks;

/*
 * Rich text attributes arrive as RichTextData objects rather than strings, and
 * dangerouslySetInnerHTML needs a string.
 */
export const toHtml = ( value ) => ( value ? String( value ) : '' );

/**
 * Reduces a rich text attribute to plain text, for places that render it as a
 * text node rather than markup.
 *
 * Parses the markup rather than stripping tags with a regular expression, so
 * entities resolve to the characters they stand for: a button labeled
 * `Fish &amp; Chips` reads as `Fish & Chips` and not as its own source. The
 * parsed document is inert, so nothing in the markup runs or loads.
 *
 * @param {*} value A rich text attribute.
 * @return {string} The text without tags or entities.
 */
export const toPlainText = ( value ) => {
	const html = toHtml( value );

	if ( ! html ) {
		return '';
	}

	const parsed = new window.DOMParser().parseFromString( html, 'text/html' );

	return parsed.body.textContent || '';
};

/**
 * Whether a block is a paragraph with no visible content, which the minimap
 * draws as blank space. Whitespace, `&nbsp;` and line breaks alone count as
 * empty; any other element, such as an inline image, does not.
 *
 * @param {Object} block Block to check.
 * @return {boolean} True for an empty paragraph.
 */
export const isEmptyParagraph = ( block ) => {
	if ( block.name !== 'core/paragraph' ) {
		return false;
	}

	const html = toHtml( block.attributes.content );

	if ( ! html ) {
		return true;
	}

	const { body } = new window.DOMParser().parseFromString(
		html,
		'text/html'
	);

	return ! body.textContent.trim() && ! body.querySelector( ':not(br)' );
};

/**
 * Whether a block has inner blocks that draw something. Children that are
 * all empty paragraphs would leave the parent as an anonymous blank box, so
 * they do not count.
 *
 * @param {Object} block Block to check.
 * @return {boolean} True when at least one child is visible.
 */
export const hasVisibleChildren = ( block ) =>
	( block.innerBlocks || [] ).some( ( inner ) => ! isEmptyParagraph( inner ) );

/**
 * The classes every minimap entry carries: `minimap-block` for shared styling
 * plus the block name with its slash flattened, e.g. `core-image`, so styles
 * and tests can address a block type directly.
 *
 * @param {Object}    block Block being rendered.
 * @param {...string} extra Additional class names; falsy entries are dropped.
 * @return {string} Space separated class list.
 */
export const blockClasses = ( block, ...extra ) =>
	[ 'minimap-block', block.name.replace( /\//g, '-' ), ...extra ]
		.filter( Boolean )
		.join( ' ' );

/**
 * The block type's translated title, falling back to the raw block name for
 * types not registered on the client.
 *
 * @param {Object} block Block being rendered.
 * @return {string} Human readable title.
 */
export const blockTitle = ( block ) => {
	const blockType = getBlockType( block.name );

	return ( blockType && blockType.title ) || block.name;
};
