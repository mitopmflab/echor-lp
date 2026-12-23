(function(){
var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;

// Scroll reveal: only sections below the first view; nothing is hidden without JS or with reduced motion.
if('IntersectionObserver'in window&&!reduce){var obs=new IntersectionObserver(function(entries){entries.forEach(function(e){if(e.isIntersecting){e.target.classList.remove('pending');e.target.classList.add('visible');obs.unobserve(e.target)}})},{threshold:.07});document.querySelectorAll('.reveal').forEach(function(el){if(el.getBoundingClientRect().top>innerHeight){el.classList.add('pending');obs.observe(el)}})}

// Copy hashtag and mention. Falls back to a hidden textarea where the Clipboard API is not available.
function legacyCopy(text){var t=document.createElement('textarea');t.value=text;t.setAttribute('readonly','');t.style.position='fixed';t.style.top='0';t.style.opacity='0';document.body.appendChild(t);t.select();t.setSelectionRange(0,text.length);var ok=false;try{ok=document.execCommand('copy')}catch(e){}document.body.removeChild(t);return ok}
document.querySelectorAll('[data-copy]').forEach(function(b){b.addEventListener('click',function(){var text=b.getAttribute('data-copy');var done=function(){b.textContent=b.getAttribute('data-done')};var fail=function(){b.textContent=b.getAttribute('data-fail')};if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(done,function(){legacyCopy(text)?done():fail()})}else{legacyCopy(text)?done():fail()}})});

// Welcome slider: CSS scroll-snap does the swiping; this only drives the buttons, dots and arrow keys.
var track=document.querySelector('.welcome-track');if(!track)return;
var dots=[].slice.call(document.querySelectorAll('[data-index]'));var slides=[].slice.call(track.children);var current=0;
function go(i){i=Math.max(0,Math.min(slides.length-1,i));var left=slides[i].offsetLeft-track.offsetLeft;if(track.scrollTo){try{track.scrollTo({left:left,behavior:reduce?'auto':'smooth'})}catch(e){track.scrollLeft=left}}else{track.scrollLeft=left}}
function sync(){var x=track.scrollLeft;current=slides.reduce(function(best,el,i){return Math.abs(el.offsetLeft-track.offsetLeft-x)<Math.abs(slides[best].offsetLeft-track.offsetLeft-x)?i:best},0);dots.forEach(function(d,i){d.setAttribute('aria-current',String(i===current))})}
track.addEventListener('scroll',sync,{passive:true});
dots.forEach(function(d){d.addEventListener('click',function(){go(+d.getAttribute('data-index'))})});
document.querySelectorAll('[data-slide]').forEach(function(b){b.addEventListener('click',function(){go(current+ +b.getAttribute('data-slide'))})});
track.addEventListener('keydown',function(e){if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();go(current+(e.key==='ArrowRight'?1:-1))}});
})();
