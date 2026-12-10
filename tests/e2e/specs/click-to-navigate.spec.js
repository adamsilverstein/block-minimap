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

/**
 * Waits until the canvas, the minimap and the spotlight stop moving: the
 * same positions over several animation frames.
 *
 * @param {import('@playwright/test').Page} page Playwright page.
 */
const waitForSettled = ( page ) =>
	expect
		.poll( () =>
			page.evaluate( async () => {
				const container =
					document.getElementById( 'minimap-container' );
				const read = () => {
					const canvas = document.querySelector(
						'iframe[name="editor-canvas"]'
					).contentDocument.scrollingElement;
					const spotlight =
						document.querySelector( '.minimap-spotlight' );
					let scroller = container.parentElement;

					while (
						! /^(auto|scroll|overlay)$/.test(
							window.getComputedStyle( scroller ).overflowY
						)
					) {
						scroller = scroller.parentElement;
					}

					return [
						canvas.scrollTop,
						scroller.scrollTop,
						spotlight ? spotlight.style.transform : '',
					].join();
				};
				const before = read();

				for ( let frame = 0; frame < 5; frame++ ) {
					await new Promise( ( resolve ) =>
						window.requestAnimationFrame( resolve )
					);
				}

				return read() === before;
			} )
		)
		.toBe( true );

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
			await waitForSettled( page );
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

		test( 'jumps at once when motion is reduced', async ( { page } ) => {
			await page.emulateMedia( { reducedMotion: 'reduce' } );

			const entry = await findVisibleEntry( page, 'last' );

			expect( entry ).not.toBeNull();

			await page.mouse.click( entry.x, entry.y );

			// No polling: an instant scroll is done by the time click returns.
			const position = await paragraphInCanvas( page, entry.index );

			expect( position ).toBeGreaterThan( 0.2 );
			expect( position ).toBeLessThan( 0.8 );
		} );

		test( 'clicking a link in an entry scrolls without leaving the editor', async ( {
			page,
		} ) => {
			const entry = await findVisibleEntry( page, 'last' );

			expect( entry ).not.toBeNull();

			await page.evaluate( ( index ) => {
				const { getBlockOrder } =
					window.wp.data.select( 'core/block-editor' );

				window.wp.data
					.dispatch( 'core/block-editor' )
					.updateBlockAttributes( getBlockOrder()[ index ], {
						content:
							'<a href="/?minimap-link-followed">A linked paragraph</a> with more text after it.',
					} );

				// Leaving the editor may be held up by its unsaved changes
				// prompt, so record whether the click was stopped instead.
				window.addEventListener( 'click', ( event ) => {
					if ( event.target.closest( '#minimap-container a' ) ) {
						window.minimapLinkPrevented = event.defaultPrevented;
					}
				} );
			}, entry.index );

			const link = getMinimap( page ).locator(
				'a[href="/?minimap-link-followed"]'
			);

			await expect( link ).toHaveCount( 1 );

			const url = page.url();
			const box = await link.boundingBox();

			await page.mouse.click( box.x + 5, box.y + box.height / 2 );

			await expect
				.poll( () =>
					page.evaluate( () => window.minimapLinkPrevented )
				)
				.toBe( true );
			expect( page.url() ).toBe( url );
			await expect
				.poll( () => paragraphInCanvas( page, entry.index ) )
				.toBeLessThan( 0.8 );
		} );

		test( 'pressing and dragging across the minimap does not jump', async ( {
			page,
		} ) => {
			// No text gets selected, so only the pointer movement holds it back.
			await page.addStyleTag( {
				content: '#minimap-container { user-select: none; }',
			} );

			const entry = await findVisibleEntry( page, 'last' );

			expect( entry ).not.toBeNull();

			await page.mouse.move( entry.x, entry.y );
			await page.mouse.down();
			await page.mouse.move( entry.x, entry.y - 30, { steps: 5 } );
			await page.mouse.up();
			await waitForSettled( page );

			expect( await canvasScrollTop( page ) ).toBe( 0 );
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
		await waitForSettled( page );
		const before = await canvasScrollTop( page );

		await page.locator( '.minimap-spotlight' ).click();
		await waitForSettled( page );

		expect(
			Math.abs( ( await canvasScrollTop( page ) ) - before )
		).toBeLessThan( 20 );
	} );

	test( 'a frame drag released off the frame keeps the drag result', async ( {
		page,
	} ) => {
		await expect( page.locator( '.minimap-spotlight' ) ).toBeVisible();
		await waitForSettled( page );

		const box = await page.locator( '.minimap-spotlight' ).boundingBox();
		const x = box.x + box.width / 2;
		const y = box.y + 5;

		await page.mouse.move( x, y );
		await page.mouse.down();
		await page.mouse.move( x, y + 60, { steps: 8 } );
		// Leave the frame sideways: the captured pointer still ends the drag.
		await page.mouse.move( box.x - 100, y + 60, { steps: 4 } );
		await waitForSettled( page );
		const dragged = await canvasScrollTop( page );

		expect( dragged ).toBeGreaterThan( 0 );

		await page.mouse.up();
		await waitForSettled( page );

		expect(
			Math.abs( ( await canvasScrollTop( page ) ) - dragged )
		).toBeLessThan( 5 );
	} );
} );
