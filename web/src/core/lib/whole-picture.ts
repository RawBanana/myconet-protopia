/**
 * Photos appear only once they are complete, in one short fade, instead of filling in from top to bottom
 * (Roux, 28 Dec 2026). The space keeps its plain colour until then. Used by core/components/WholePicture.tsx.
 */

const WIDTHS = [384, 640, 828, 1200, 1920]
const small = (src: string, w: number) => `/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=75`

/** The smaller copies of an uploaded photo (Next's image endpoint, see modules/m20-stays/book/Thumb.tsx) */
export function sizedPhoto(src: string): { src: string; srcSet?: string } {
  if (!/^https:\/\//.test(src)) return { src }
  return { src: small(src, 828), srcSet: WIDTHS.map(w => `${small(src, w)} ${w}w`).join(', ') }
}

/**
 * Runs in <head>, before any photo, so none is missed. The CSS (globals.css, "Whole pictures") hides a waiting photo
 * only once this has marked the page: without JavaScript every photo just shows. A smaller copy that can't be had is
 * replaced by the original; a photo that can't load at all shows its description.
 */
export const WHOLE_PICTURE_SCRIPT = `(function(d){
var seen={},still=matchMedia('(prefers-reduced-motion: reduce)').matches;
function done(e){
var i=e.target;if(!i||i.tagName!=='IMG'||!i.hasAttribute('data-whole')||i.hasAttribute('data-shown'))return;
var src=i.currentSrc||i.src,shown=false;
if(e.type==='error'&&src.indexOf('/_next/image?')>=0){
var o=new URL(src).searchParams.get('url');if(o){i.removeAttribute('srcset');i.src=o;return}
}
function show(){if(shown)return;shown=true;i.setAttribute('data-shown','');
if(e.type==='load'&&!still&&!seen[src]&&i.animate)i.animate([{opacity:0,offset:0}],{duration:250,easing:'ease-out'});
seen[src]=1}
if(e.type==='load'&&i.decode){i.decode().then(show,show);setTimeout(show,1500)}else show()
}
d.addEventListener('load',done,true);d.addEventListener('error',done,true);
d.documentElement.setAttribute('data-pictures','whole')
})(document)`
