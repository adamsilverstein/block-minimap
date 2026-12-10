/**
 * External dependencies
 */
const { test, expect } = require( '@wordpress/e2e-test-utils-playwright' );

/**
 * Internal dependencies
 */
const {
	openMinimap,
	getMinimap,
	saveSpotlight,
} = require( '../utils/minimap' );
const { fillWithParagraphs } = require( '../utils/scroll' );

const canvasScrollTop = ( page ) =>
	page
		.frame( { name: 'editor-canvas' } )
		.evaluate( () => document.scrollingElement.scrollTop );

/**
 * Where a paragraph sits in the canvas viewport, as a share of its height:
 * 0 at the top edge, 1 at the bottom edge.
 *
 * @param {import('@playwright/test').Page} page  Playwright page.
 * @param {number}                          index Paragraph index.
 * @return {Promise<number>} The paragraph's middle, as a share of the view.
 */
const paragraphInCanvas = ( page, index ) =>
	page.frame( { name: 'editor-canvas' } ).evaluate( ( i ) => {
		const rect = document
			.querySelectorAll( '.is-root-container > [data-block]' )
			[ i ].getBoundingClientRect();

		return (
			( rect.top + rect.height / 2 ) /
			document.scrollingElement.clientHeight
		);
	}, index );

/**
 * Finds a paragraph entry the sidebar already shows, clear of the spotlight,
 * so clicking it does not first scroll the sidebar (which moves the canvas
 * through the scroll sync on its own).
 *
 * @param {import('@playwright/test').Page} page  Playwright page.
 * @param {string}                          which 'first' or 'last'.
 * @return {Promise<?Object>} The entry's index and center point.
 */
const findVisibleEntry = ( page, which ) =>
	getMinimap( page ).evaluate( ( container, edge ) => {
		const { getComputedStyle } = window;
		let scroller = container.parentElement;

		while (
			! /^(auto|scroll|overlay)$/.test(
				getComputedStyle( scroller ).overflowY
			)
		) {
			scroller = scroller.parentElement;
		}

		const view = scroller.getBoundingClientRect();
		const spotlight = document.querySelector( '.minimap-spotlight' );
		const frame =
			spotlight && ! spotlight.hidden
				? spotlight.getBoundingClientRect()
				: null;
		const entries = Array.from(
			container.querySelectorAll( ':scope > .core-paragraph' )
		);
		const found = entries
			.map( ( entry, index ) => ( {
				entry,
				index,
				rect: entry.getBoundingClientRect(),
			} ) )
			.filter(
				( { entry, rect } ) =>
					// Not under the sidebar's sticky header.
					entry.contains(
						document.elementFromPoint(
							rect.left + rect.width / 2,
							rect.top + 1
						)
					) &&
					rect.top >= view.top &&
					rect.bottom <= view.bottom &&
					( ! frame ||
						rect.bottom < frame.top - 4 ||
						rect.top > frame.bottom + 4 )
			);
		const pick = edge === 'first' ? found[ 0 ] : found[ found.length - 1 ];

		return pick
			? {
					index: pick.index,
					x: pick.rect.left + pick.rect.width / 2,
					y: pick.rect.top + pick.rect.height / 2,
				}
			: null;
	}, which );

for ( const spotlight of [ true, false ] ) {
	test.describe( `Click to navigate, highlight ${
		spotlight ? 'on' : 'off'
	}`, () => {
		test.beforeEach( async ( { admin, page } ) => {
			await admin.createNewPost( { title: 'Click to navigate' } );
			await saveSpotlight( page, spotlight );
			await fillWithParagraphs( page, 40 );
			await openMinimap( page );
		} );

		test.afterEach( async ( { page } ) => {
			// The preference follows the user, so leave it on the default.
			await saveSpotlight( page, true );
		} );

		test( 'clicking an entry below the view brings its block into view', async ( {
			page,
		} ) => {
			expect( await canvasScrollTop( page ) ).toBe( 0 );

			const entry = await findVisibleEntry( page, 'last' );

			expect( entry ).not.toBeNull();
			// The block starts out below the canvas viewport.
			expect(
				await paragraphInCanvas( page, entry.index )
			).toBeGreaterThan( 1 );

			await page.mouse.click( entry.x, entry.y );

			// The clicked block lands near the middle of the canvas.
			await expect
				.poll( () => paragraphInCanvas( page, entry.index ) )
				.toBeGreaterThan( 0.2 );
			await expect
				.poll( () => paragraphInCanvas( page, entry.index ) )
				.toBeLessThan( 0.8 );
		} );

		test( 'clicking an entry above the view scrolls back up to it', async ( {
			page,
		} ) => {
			await page.frame( { name: 'editor-canvas' } ).evaluate( () => {
				document
					.querySelectorAll(
						'.is-root-container > [data-block]'
					)[ 35 ]
					.scrollIntoView( { block: 'center' } );
			} );
			await expect
				.poll( () => paragraphInCanvas( page, 35 ) )
				.toBeCloseTo( 0.5, 1 );

			// Let the minimap catch up with the canvas.
			await page.waitForTimeout( 300 );
			const entry = await findVisibleEntry( page, 'first' );

			expect( entry ).not.toBeNull();
			// The block starts out above the canvas viewport.
			expect( await paragraphInCanvas( page, entry.index ) ).toBeLessThan(
				0
			);

			await page.mouse.click( entry.x, entry.y );

			await expect
				.poll( () => paragraphInCanvas( page, entry.index ) )
				.toBeGreaterThan( 0.2 );
			await expect
				.poll( () => paragraphInCanvas( page, entry.index ) )
				.toBeLessThan( 0.8 );
		} );
	} );
}

test.describe( 'Click to navigate with the spotlight', () => {
	test.beforeEach( async ( { admin, page } ) => {
		await admin.createNewPost( { title: 'Click to navigate' } );
		await saveSpotlight( page, true );
		await fillWithParagraphs( page, 40 );
		await openMinimap( page );
	} );

	test( 'clicking the frame itself leaves the canvas where it is', async ( {
		page,
	} ) => {
		await page.frame( { name: 'editor-canvas' } ).evaluate( () => {
			document
				.querySelectorAll( '.is-root-container > [data-block]' )[ 20 ]
				.scrollIntoView( { block: 'start' } );
		} );
		await expect( page.locator( '.minimap-spotlight' ) ).toBeVisible();
		// Let the sync settle before reading where the canvas sits.
		await page.waitForTimeout( 300 );
		const before = await canvasScrollTop( page );

		await page.locator( '.minimap-spotlight' ).click();
		await page.waitForTimeout( 300 );

		expect(
			Math.abs( ( await canvasScrollTop( page ) ) - before )
		).toBeLessThan( 20 );
	} );
} );
