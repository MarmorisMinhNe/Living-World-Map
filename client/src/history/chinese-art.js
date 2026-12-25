/*
 * Decorations for China's History panel: an ink dragon in the clouds across the top and a red name seal.
 * Colours and frame are CSS (history.css).
 */

/** One of the "Nine Dragons" by Chen Rong, 1244. */
export const inkDragon = () => '<div class="cdragon"><img src="/history/art/ink-dragon.webp" alt="" width="800" height="435" decoding="async"></div>';
/** The seal reads Zhongguo, "China", in traditional characters. */
export const chinaSeal = () => '<div class="cseal" aria-hidden="true">中<br>國</div>';
export const DRAGON_CREDIT = 'Header picture: Chen Rong, "Nine Dragons" (one part of the scroll), 1244, Museum of Fine Arts, Boston. Public domain, image from <a href="https://commons.wikimedia.org/wiki/File:Nine-Dragons1.jpg" target="_blank" rel="noopener">Wikimedia Commons</a>. The red seal reads "China".';
