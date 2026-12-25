/*
 * Decorations for Japan's History panel: a light paper scroll with Hokusai's Great Wave across the top and a red
 * name seal, like the ones artists stamp on their prints. Colours and paper texture are CSS (history.css).
 */

/** "Under the Wave off Kanagawa" by Katsushika Hokusai, about 1830-32. */
export const greatWave = () => '<div class="jwave"><img src="/history/art/great-wave.webp" alt="" width="1000" height="510" decoding="async"></div>';
/** The seal reads Nihon, "Japan". */
export const seal = () => '<div class="jseal" aria-hidden="true">日<br>本</div>';
export const WAVE_CREDIT = 'Header picture: Katsushika Hokusai, "Under the Wave off Kanagawa" (the Great Wave), about 1830–32. Public domain, image from <a href="https://commons.wikimedia.org/wiki/File:Tsunami_by_hokusai_19th_century.jpg" target="_blank" rel="noopener">Wikimedia Commons</a>. The red seal reads "Japan".';
