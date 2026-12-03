import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  NEWS_CARD_BG_EFFECTS,
  NEWS_CARD_TEMPLATES,
  NEWS_CARD_TEXT_EFFECTS,
  createDefaultNewsCard,
  createDefaultNewsCardPlayoutConfig,
  getActiveNewsCard,
  getNextEnabledNewsCardIndex,
  mergeNewsCardPlayoutConfig,
  normalizeTemplateId,
  renderNewsCardFrame,
  resolveActiveNewsCardMedia,
  resolveActiveTextSlide,
} from './newsCardEngine';

describe('newsCardEngine', () => {
  it('exposes 17 clean broadcast templates including Impact Crimson Frame and Steel Plate Breaking without third-party channel names', () => {
    assert.equal(NEWS_CARD_TEMPLATES.length, 17);
    assert.equal(
      NEWS_CARD_TEMPLATES.some(
        (t) =>
          t.id === 'breaking_band' ||
          t.id === 'sathiyam_3col' ||
          t.id === 'triple_window_grid' ||
          t.id === 'debate_multi_panel'
      ),
      false
    );
    const forbidden = /\b(polimer|sun|sathiyam|aaj\s*tak|news\s*18|tv9|india\s*tv)\b/i;
    for (const tpl of NEWS_CARD_TEMPLATES) {
      assert.equal(forbidden.test(tpl.name), false, `Forbidden channel name in ${tpl.name}`);
      assert.equal(forbidden.test(tpl.shortLabel), false, `Forbidden channel name in ${tpl.shortLabel}`);
      assert.equal(forbidden.test(tpl.description), false, `Forbidden channel name in ${tpl.description}`);
    }
    assert.equal(NEWS_CARD_BG_EFFECTS.length, 6);
    assert.equal(NEWS_CARD_TEXT_EFFECTS.length, 10);
    assert.equal(normalizeTemplateId('breaking_band'), 'news_headline');
    assert.equal(normalizeTemplateId('sathiyam_3col'), 'sun_dual_video');
    assert.equal(normalizeTemplateId('triple_window_grid'), 'sun_dual_video');
    assert.equal(normalizeTemplateId('debate_multi_panel'), 'polimer_white');
    assert.equal(normalizeTemplateId('impact_crimson_frame'), 'impact_crimson_frame');
    assert.equal(normalizeTemplateId('steel_plate_breaking'), 'steel_plate_breaking');

    const cfg = createDefaultNewsCardPlayoutConfig('/uploads/logo.png');
    assert.equal(cfg.cards.length, 5);
    assert.equal(cfg.cards[0].cg.locationText, 'Salem');
    assert.equal(cfg.cards[0].cg.lineHeight, 1.45);
    assert.equal(cfg.cards[0].cg.mediaFitMode, 'fill');
    assert.equal(cfg.cards[1].cg.locationText, 'Salem');
    assert.equal(cfg.loopPlaylist, true);

    const studio3d = createDefaultNewsCard('studio_3d_plate');
    assert.equal(studio3d.template, 'studio_3d_plate');
    assert.equal(studio3d.cg.locationText, 'Salem');

    const crystal = createDefaultNewsCard('crystal_bevel_breaking');
    assert.equal(crystal.template, 'crystal_bevel_breaking');
    assert.equal(crystal.cg.locationText, 'Salem');

    const impactCrimson = createDefaultNewsCard('impact_crimson_frame');
    assert.equal(impactCrimson.template, 'impact_crimson_frame');
    assert.equal(impactCrimson.cg.locationText, 'Salem');
    assert.equal(impactCrimson.cg.showBottomBar, true);

    const steelPlate = createDefaultNewsCard('steel_plate_breaking');
    assert.equal(steelPlate.template, 'steel_plate_breaking');
    assert.equal(steelPlate.cg.locationText, 'Salem');
    assert.equal(steelPlate.cg.showBottomBar, true);
  });

  it('merges partial config cleanly and resolves media playlist & animated breaking text slides', () => {
    const merged = mergeNewsCardPlayoutConfig(
      {
        active: true,
        currentIndex: 0,
        cards: [
          createDefaultNewsCard('sun_dual_video', {
            id: 'c1',
            headlineText: 'Main Point',
            mediaPlaylist: [
              { id: 'm1', title: 'Clip 1', kind: 'video', url: '/uploads/v1.mp4', durationSec: 12 },
              { id: 'm2', title: 'Photo 2', kind: 'image', url: '/uploads/p2.jpg', durationSec: 8 },
            ],
            activeMediaIndex: 1,
            textSlides: [
              { id: 's1', headlineText: 'Slide Two', durationSec: 5 },
              { id: 's2', headlineText: 'Slide Three', durationSec: 5 },
            ],
            slideIntervalSec: 5,
          }),
        ],
      },
      '/uploads/logo.png'
    );

    const active = getActiveNewsCard(merged);
    assert.equal(active.card?.id, 'c1');
    const media = resolveActiveNewsCardMedia(active.card);
    assert.equal(media.kind, 'image');
    assert.equal(media.url, '/uploads/p2.jpg');
    assert.equal(media.clipCount, 2);

    const slide0 = resolveActiveTextSlide(active.card!, 1000, 1000);
    assert.equal(slide0.headline, 'Main Point');
    const slide1 = resolveActiveTextSlide(active.card!, 6500, 1000);
    assert.equal(slide1.headline, 'Slide Two');
    const slide2 = resolveActiveTextSlide(active.card!, 11500, 1000);
    assert.equal(slide2.headline, 'Slide Three');
    const slideLoop = resolveActiveTextSlide(active.card!, 16500, 1000);
    assert.equal(slideLoop.headline, 'Main Point');

    const sanitized = mergeNewsCardPlayoutConfig({
      cards: [
        {
          id: 'legacy1',
          title: 'Sathiyam 3-Column News',
          template: 'sathiyam_3col',
        } as any,
        {
          id: 'legacy2',
          title: 'Polimer Red Breaking',
          template: 'polimer_red',
        } as any,
        {
          id: 'legacy3',
          title: 'Multi-Panel Debate Studio',
          template: 'debate_multi_panel',
        } as any,
      ],
    });
    assert.equal(sanitized.cards[0].template, 'sun_dual_video');
    assert.equal(sanitized.cards[0].title, 'Dual Visual Split');
    assert.equal(sanitized.cards[1].title, 'Crimson Flash + Reporter');
    assert.equal(sanitized.cards[2].template, 'polimer_white');
  });

  it('advances across enabled cards, skips disabled cards, loops cleanly, and respects loopPlaylist=false', () => {
    const cards = [
      createDefaultNewsCard('full_breaking', { id: 'a', enabled: true }),
      createDefaultNewsCard('half_breaking', { id: 'b', enabled: false }),
      createDefaultNewsCard('arrow_flash_plate', { id: 'c', enabled: true }),
    ];
    assert.equal(getNextEnabledNewsCardIndex(cards, 0, true), 2);
    assert.equal(getNextEnabledNewsCardIndex(cards, 2, true), 0);
    assert.equal(getNextEnabledNewsCardIndex(cards, 2, false), -1);
  });

  it('displays the News Logo across ALL 14 templates and preserves custom/fallback logoUrl options', () => {
    const createMockCtx = () => {
      const drawnImages: Array<{ img: any; w: number; h: number }> = [];
      const noop = () => {};
      const grad = { addColorStop: noop };
      const ctx: any = {
        save: noop,
        restore: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        arc: noop,
        ellipse: noop,
        roundRect: noop,
        arcTo: noop,
        quadraticCurveTo: noop,
        bezierCurveTo: noop,
        rect: noop,
        clip: noop,
        fill: noop,
        stroke: noop,
        fillRect: noop,
        strokeRect: noop,
        clearRect: noop,
        fillText: noop,
        strokeText: noop,
        translate: noop,
        rotate: noop,
        scale: noop,
        setLineDash: noop,
        createLinearGradient: () => grad,
        createRadialGradient: () => grad,
        measureText: (txt: string) => ({ width: (txt || '').length * 14 }),
        drawImage: (img: any, _x: number, _y: number, w: number, h: number) => {
          drawnImages.push({ img, w, h });
        },
        __drawnImages: drawnImages,
      };
      return ctx;
    };

    const fakeLogoImg: any = {
      complete: true,
      naturalWidth: 256,
      naturalHeight: 128,
      width: 256,
      height: 128,
    };

    for (const tpl of NEWS_CARD_TEMPLATES) {
      const card = createDefaultNewsCard(tpl.id, {
        cg: {
          ...createDefaultNewsCard(tpl.id).cg,
          showHeader: false,
          showLogoBadge: true,
          logoUrl: '/uploads/custom_news_logo.png',
        },
      });
      assert.equal(card.cg.showLogoBadge, true);
      assert.equal(card.cg.logoUrl, '/uploads/custom_news_logo.png');

      const ctx = createMockCtx();
      renderNewsCardFrame(ctx, card, 0, 0, 1920, 1080, 123456, {
        fallbackChannelLogoUrl: '/uploads/channel_fallback.png',
        getImage: (u) => (u === '/uploads/custom_news_logo.png' ? fakeLogoImg : null),
      });
      assert.ok(
        ctx.__drawnImages.some((entry: any) => entry.img === fakeLogoImg),
        `Expected template "${tpl.id}" to render the News Logo badge via drawImage`
      );
    }
  });
});

