import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

for (const name of ['santa-hat', 'santa-beard', 'reindeer-antlers', 'reindeer-red-nose']) {
  it(`${name}: runtime pixels match the trimmed/resized original, including shadows`, () => {
    // Arrange: use the installed artwork tool, with exactly the production transform.
    const options = { maxBuffer: 8 * 1024 * 1024 };
    const expected = execFileSync('magick', [`transparent/${name}.png`, '-trim', '+repage', '-resize', '960x960>', '-depth', '8', 'rgba:-'], options);
    // Act: decode the shipped copy independently.
    const actual = execFileSync('magick', [`public/assets/props/${name}.png`, '-depth', '8', 'rgba:-'], options);
    // Assert: no artwork, nonzero-alpha fringe or shadow was removed.
    expect(actual.equals(expected)).toBe(true);
  });
}
