import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createMediaBatchQueue,
  shouldPersistInBackgroundUpload,
  shouldEagerUploadOnImport,
  shouldEagerVaultSaveOnImport,
} from './folderImport.ts';
import { computeFastPlaylistSignature } from './playoutPlaybackEngine.ts';
import { buildPlaylistItemsFromNativePickedFiles } from './nativeWindowsPicker.ts';

describe('Playout File & Folder Persistence across Restarts', () => {
  it('queues >50MB movies and large folder files #3..#N for non-blocking background persistence', () => {
    const movieSize = 650 * 1024 * 1024; // 650 MB HD movie
    assert.equal(shouldEagerUploadOnImport('BigMovie.mp4', 0, 1, movieSize), false);
    assert.equal(shouldPersistInBackgroundUpload(movieSize, false), true);
    assert.equal(shouldPersistInBackgroundUpload(movieSize, true), false);

    // 40-file folder: clips #3..#39 skip eager upload so playback starts instantly,
    // then persist gently via background queue so every file survives Windows reboot
    assert.equal(shouldEagerUploadOnImport('Song15.mp4', 14, 40, 18 * 1024 * 1024), false);
    assert.equal(shouldPersistInBackgroundUpload(18 * 1024 * 1024, false), true);

    // Eager IndexedDB vault threshold supports up to 150 MB clips
    assert.equal(shouldEagerVaultSaveOnImport(0, 1, 120 * 1024 * 1024), true);
  });

  it('createMediaBatchQueue triggers onComplete after flushing all deferred persistence items', async () => {
    const flushedIds: string[] = [];
    let completed = false;
    await new Promise<void>((resolve) => {
      const q = createMediaBatchQueue<{ id: string }>({
        concurrency: 2,
        flushIntervalMs: 80,
        getId: (it) => it.id,
        worker: async (it) => ({ serverUrl: `/uploads/${it.id}.mp4` }),
        onFlush: (patches) => {
          for (const k of patches.keys()) flushedIds.push(k);
        },
        onComplete: () => {
          completed = true;
          resolve();
        },
      });
      q.enqueue([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]);
    });
    assert.equal(completed, true);
    assert.deepEqual(flushedIds.sort(), ['a', 'b', 'c', 'd']);
  });

  it('computeFastPlaylistSignature detects serverUrl updates on any clip in a large playlist', () => {
    const baseClips = Array.from({ length: 60 }, (_, idx) => ({
      id: `clip-${idx}`,
      title: `Clip ${idx}`,
      duration: 120,
      enabled: true,
      folderName: 'Movies',
      url: `blob:http://localhost/clip-${idx}`,
      serverUrl: idx < 2 ? `/uploads/1234_clip-${idx}.mp4` : undefined,
    }));

    const sigBefore = computeFastPlaylistSignature(baseClips, 0);

    // Background persistence completes on clip #25 (not first, mid, last, or active)
    const afterUpload = baseClips.map((c, idx) =>
      idx === 25 ? { ...c, serverUrl: '/uploads/5678_clip-25.mp4' } : c
    );
    const sigAfter = computeFastPlaylistSignature(afterUpload, 0);

    assert.notEqual(
      sigBefore,
      sigAfter,
      'Signature must change when any clip finishes persisting to serverUrl so auto-save triggers immediately'
    );
  });

  it('buildPlaylistItemsFromNativePickedFiles preserves zero-copy local-file URLs and folderName', () => {
    const items = buildPlaylistItemsFromNativePickedFiles(
      [
        {
          id: 'loc_a1b2c3d4e5f60708',
          url: '/api/media/local-file?id=loc_a1b2c3d4e5f60708',
          serverUrl: '/api/media/local-file?id=loc_a1b2c3d4e5f60708',
          fileName: 'Episode 01.mp4',
          title: 'Episode 01',
          size: 420 * 1024 * 1024,
          folderName: 'Evening Serials',
          localPath: 'D:\\Broadcast\\Evening Serials\\Episode 01.mp4',
        },
        {
          id: 'loc_1122334455667788',
          url: '/api/media/local-file?id=loc_1122334455667788',
          serverUrl: '/api/media/local-file?id=loc_1122334455667788',
          fileName: 'SponsorBanner.png',
          title: 'SponsorBanner',
          size: 240_000,
          isImage: true,
        },
      ],
      {
        idPrefix: 'vid',
        category: 'PROGRAM',
        fallbackFolderName: 'Evening Serials',
        batchTimestamp: 1700000000000,
      }
    );

    assert.equal(items.length, 2);
    assert.equal(items[0].url, '/api/media/local-file?id=loc_a1b2c3d4e5f60708');
    assert.equal(items[0].serverUrl, '/api/media/local-file?id=loc_a1b2c3d4e5f60708');
    assert.equal(items[0].videoUrl, '/api/media/local-file?id=loc_a1b2c3d4e5f60708');
    assert.equal(items[0].folderName, 'Evening Serials');
    assert.equal(items[0].enabled, true);
    assert.equal(items[1].duration, 15);
    assert.equal(items[1].folderName, 'Evening Serials');
  });

  it('News Card resolveActiveTextSlide plays Home headline first AND all extra Breaking Slides without clipping duration', async () => {
    const {
      createDefaultNewsCard,
      resolveActiveTextSlide,
      computeEffectiveNewsCardDurationSec,
      resolveActiveNewsCardMedia,
    } = await import('./newsCardEngine.ts');
    const {
      shouldKeepYouTubeLayerMounted,
      isYouTubeLiveStageActive,
    } = await import('./youtubeLive.ts');

    const card = createDefaultNewsCard('arrow_flash_plate', {
      headlineText: 'HOME HEADLINE SLIDE 1',
      durationSec: 15,
      slideIntervalSec: 6,
      textSlides: [
        { id: 's2', headlineText: 'EXTRA SLIDE 2', durationSec: 6 },
        { id: 's3', headlineText: 'EXTRA SLIDE 3', durationSec: 6 },
        { id: 's4', headlineText: 'EXTRA SLIDE 4', durationSec: 6 },
        { id: 's5', headlineText: 'EXTRA SLIDE 5', durationSec: 6 },
      ],
    });

    assert.equal(card.overlayMode, 'with_channel_logo', 'default News Card must show live CG channel logo');
    // 5 total slides (Home + 4 extra) * 6s = 30s > base 15s
    assert.equal(computeEffectiveNewsCardDurationSec(card), 30);

    const t0 = 1_700_000_000_000;
    const s0 = resolveActiveTextSlide(card, t0 + 1000, t0);
    assert.equal(s0.slideCount, 5);
    assert.equal(s0.slideIndex, 0);
    assert.equal(s0.headline, 'HOME HEADLINE SLIDE 1');

    const s1 = resolveActiveTextSlide(card, t0 + 7000, t0);
    assert.equal(s1.slideIndex, 1);
    assert.equal(s1.headline, 'EXTRA SLIDE 2');

    const s4 = resolveActiveTextSlide(card, t0 + 25000, t0);
    assert.equal(s4.slideIndex, 4);
    assert.equal(s4.headline, 'EXTRA SLIDE 5');

    // Verify HLS & YouTube source resolution on News Card
    const hlsCard = createDefaultNewsCard('half_breaking', {
      sourceType: 'hls',
      hlsUrl: 'https://live.example.com/news/stream.m3u8',
    });
    const resHls = resolveActiveNewsCardMedia(hlsCard);
    assert.equal(resHls.kind, 'hls');
    assert.equal(resHls.url, 'https://live.example.com/news/stream.m3u8');

    const ytCard = createDefaultNewsCard('half_breaking', {
      sourceType: 'youtube',
      youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      youtubeVideoId: 'dQw4w9WgXcQ',
    });
    const resYt = resolveActiveNewsCardMedia(ytCard);
    assert.equal(resYt.kind, 'youtube');
    assert.equal(resYt.serverUrl, 'dQw4w9WgXcQ');

    const mockChannel = {
      status: 'PLAYING',
      newsCardPlayout: {
        active: true,
        isPlaying: true,
        loopPlaylist: true,
        currentIndex: 0,
        activeCardId: ytCard.id,
        cards: [ytCard],
      },
    } as any;
    assert.equal(shouldKeepYouTubeLayerMounted(mockChannel), true);
    assert.equal(isYouTubeLiveStageActive(mockChannel), true);
  });
});
