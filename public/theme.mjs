(() => {
  const root=document.documentElement;
  const colorKey='unicare-theme';
  const get=k=>{try{return localStorage.getItem(k)}catch{return null}};
  const save=(k,v)=>{try{localStorage.setItem(k,v)}catch{}};
  root.dataset.theme=get(colorKey)==='light'?'light':'dark';
  const glyph=(body)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+body+'</svg>';
  const sun=glyph('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19"/>');
  const moon=glyph('<path d="M20.8 14.05A9 9 0 0 1 9.94 3.19 9 9 0 1 0 20.8 14.05Z"/>');
  document.addEventListener('DOMContentLoaded',()=>{
    const bg=document.querySelector('.uc-background'),canvas=bg?.querySelector('canvas'),ctx=canvas?.getContext('2d');
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    const hover=matchMedia('(any-hover: hover) and (any-pointer: fine)');
    let dots=[],w=1,h=1,frame=0,last=0,time=0,pen='',mx=0,my=0,px=0,py=0;
    const active=()=>!reduced.matches&&!document.querySelector('.cms-shell');
    const queue=()=>{if(ctx&&!frame&&!document.hidden)frame=requestAnimationFrame(draw)};
    const mod=(x,n)=>((x+8)%(n+16)+(n+16))%(n+16)-8;
    function draw(now){
      frame=0;
      const moving=active(), auto=moving&&time<4.4;
      const targetX=moving?mx:0,targetY=moving?my:0;
      const panning=Math.abs(targetX-px)>.1||Math.abs(targetY-py)>.1;
      const delta=last?(now-last)/1000:0;
      if((auto||panning)&&last&&delta<.035){queue();return}
      last=(auto||panning)?now:0;
      if(auto)time=Math.min(4.4,time+Math.min(delta,.07));
      px+=(targetX-px)*(moving?.15:1);py+=(targetY-py)*(moving?.15:1);
      if(Math.abs(targetX-px)<.1)px=targetX;
      if(Math.abs(targetY-py)<.1)py=targetY;
      ctx.clearRect(0,0,w,h);ctx.fillStyle=pen;ctx.strokeStyle=pen;ctx.lineWidth=1;
      for(const p of dots){
        const x=mod(p.x+p.dx*time+px*p.depth,w),y=mod(p.y+p.dy*time+py*p.depth,h);
        ctx.globalAlpha=p.alpha;ctx.beginPath();
        if(p.cross){ctx.moveTo(x-p.r,y);ctx.lineTo(x+p.r,y);ctx.moveTo(x,y-p.r);ctx.lineTo(x,y+p.r);ctx.stroke();}
        else{ctx.arc(x,y,p.r,0,Math.PI*2);ctx.fill();}
      }
      if((moving&&time<4.4)||targetX!==px||targetY!==py)queue();
    }
    function resize(){
      if(!ctx)return;
      const rect=bg.getBoundingClientRect(),density=Math.min(devicePixelRatio||1,1.65);
      w=rect.width||1;h=rect.height||1;
      canvas.width=Math.round(w*density)||1;canvas.height=Math.round(h*density)||1;
      ctx.setTransform(density,0,0,density,0,0);
      const gap=Math.max(43,Math.sqrt(w*h/260));let seed=8127;
      const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
      dots=[];
      for(let y=10;y<h;y+=gap)for(let x=8;x<w;x+=gap){
        if(random()<.35)continue;
        const cross=random()<.22;
        dots.push({x:x+random()*gap*.82,y:y+random()*gap*.82,dx:(random()-.5)*9,dy:(random()-.6)*8,depth:.4+random()*.6,r:cross?2.2+random()*1.1:.65+random()*.85,alpha:.2+random()*.24,cross});
      }
      queue();
    }
    function sync(){
      const light=root.dataset.theme==='light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content',light?'#f8fcff':'#091929');
      for(const img of document.querySelectorAll('.header .logo,.cms-logo')){
        const src=light?'/logo-ink-en.png':'/logo-on-navy.png';
        if(img.getAttribute('src')!==src)img.setAttribute('src',src);
      }
      for(const button of document.querySelectorAll('[data-theme-toggle]')){
        button.innerHTML=light?moon:sun;
        button.title=light?'Switch to dark theme':'Switch to light theme';
        button.setAttribute('aria-label',button.title);button.hidden=false;
      }
      if(ctx)pen=getComputedStyle(bg).getPropertyValue('--particle').trim()||'#a9dcfa';
      last=0;queue();
    }
    document.addEventListener('click',event=>{
      const button=event.target.closest?.('[data-theme-toggle]');
      if(!button)return;
      const next=root.dataset.theme==='light'?'dark':'light';
      root.dataset.theme=next;save(colorKey,next);
      sync();
    });
    document.addEventListener('unicare:render',sync);
    reduced.addEventListener('change',sync);
    if(ctx){
      bg.classList.add('is-live');
      addEventListener('pointermove',e=>{
        if(!hover.matches||e.pointerType!=='mouse'||!active())return;
        mx=(e.clientX/w-.5)*38;my=(e.clientY/h-.5)*30;queue();
      },{passive:true});
      root.addEventListener('pointerleave',()=>{mx=my=0;queue();},{passive:true});
      document.addEventListener('visibilitychange',()=>{last=0;if(document.hidden&&frame){cancelAnimationFrame(frame);frame=0;}else queue();});
      if(typeof ResizeObserver==='function')new ResizeObserver(resize).observe(bg);else addEventListener('resize',resize,{passive:true});
      resize();
    }
    sync();
  },{once:true});
})();
