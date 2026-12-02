import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeChapterProgress,
  DEMO_TOTAL_DURATION_SEC,
  DEMO_VIDEO_CHAPTERS,
  findActiveDemoChapter,
  formatDemoTime,
  getAdjacentDemoChapter,
} from './demoVideoChapters';

test('demo video chapters are contiguous, ordered, and cover all 8 product chapters', () => {
  assert.equal(DEMO_VIDEO_CHAPTERS.length, 8);
  assert.equal(DEMO_VIDEO_CHAPTERS[0].startSec, 0);

  for (let i = 0; i < DEMO_VIDEO_CHAPTERS.length; i += 1) {
    const ch = DEMO_VIDEO_CHAPTERS[i];
    assert.equal(ch.number, i + 1);
    assert.ok(ch.endSec > ch.startSec, `chapter ${ch.id} should have positive duration`);
    assert.ok(ch.transcript.length > 40, `chapter ${ch.id} should include humanized narration text`);
    assert.ok(ch.highlights.length >= 2, `chapter ${ch.id} should list key highlights`);
    if (i > 0) {
      assert.equal(
        ch.startSec,
        DEMO_VIDEO_CHAPTERS[i - 1].endSec,
        `chapter ${ch.id} should start seamlessly where previous chapter ends`
      );
    }
  }

  const last = DEMO_VIDEO_CHAPTERS[DEMO_VIDEO_CHAPTERS.length - 1];
  assert.ok(
    Math.abs(last.endSec - DEMO_TOTAL_DURATION_SEC) < 0.25,
    'last chapter end should match master video duration'
  );
});

test('findActiveDemoChapter resolves timestamps cleanly including boundaries and out-of-range values', () => {
  assert.equal(findActiveDemoChapter(-5).id, 'ch01');
  assert.equal(findActiveDemoChapter(0).id, 'ch01');
  assert.equal(findActiveDemoChapter(28.77).id, 'ch01');
  assert.equal(findActiveDemoChapter(28.78).id, 'ch02');
  assert.equal(findActiveDemoChapter(85).id, 'ch04');
  assert.equal(findActiveDemoChapter(155).id, 'ch07');
  assert.equal(findActiveDemoChapter(999).id, 'ch08');
});

test('formatDemoTime formats seconds as M:SS cleanly', () => {
  assert.equal(formatDemoTime(0), '0:00');
  assert.equal(formatDemoTime(-10), '0:00');
  assert.equal(formatDemoTime(28.78), '0:28');
  assert.equal(formatDemoTime(65), '1:05');
  assert.equal(formatDemoTime(206.25), '3:26');
});

test('getAdjacentDemoChapter and computeChapterProgress handle bounds safely', () => {
  assert.equal(getAdjacentDemoChapter('ch01', 'prev'), null);
  assert.equal(getAdjacentDemoChapter('ch01', 'next')?.id, 'ch02');
  assert.equal(getAdjacentDemoChapter('ch08', 'next'), null);
  assert.equal(getAdjacentDemoChapter('ch08', 'prev')?.id, 'ch07');

  const ch2 = DEMO_VIDEO_CHAPTERS[1];
  assert.equal(computeChapterProgress(ch2.startSec - 1, ch2), 0);
  assert.equal(computeChapterProgress(ch2.startSec + ch2.durationSec / 2, ch2), 50);
  assert.equal(computeChapterProgress(ch2.endSec + 10, ch2), 100);
});
