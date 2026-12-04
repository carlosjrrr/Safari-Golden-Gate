/* Firefox application-menu motion adapted from Glisse Menu (MIT).
 * Copyright (c) 2026 Kelvin Zhang. See LICENSE.
 * https://github.com/0kzh/glisse/blob/main/src/menu.tsx
 * Native popup/commands/focus are retained; no React or refraction runtime.
 */
var GoldenGateMenuMotion = Object.freeze({
  setup(window, read) {
    const doc = window.document, reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let animations = [], timer = 0, closing = false, finishing = false, skipClose = false, prepared = null;
    const active = () => read("menu-animation") && read("menu-pill") && !reduced.matches && !doc.documentElement.hasAttribute("customizing");
    const clamp = n => Math.max(0, Math.min(1, n));
    const fall = [0,.02,.07,.13,.21,.3,.38,.47,.56,.65,.73,.82,.89,.95,.99,1,.98,.92,.78,.5,0];
    const inset = [0,.07,.24,.46,.69,.88,1,.98,.89,.8,.72,.64,.57,.52,.42,.31,.21,.1,0,0,0];
    const tilt = [0,.4,.8,4.5,9.5,11.1,10.1,8.4,6.8,4.9,2.9,1.9,1.1,.2,0,0,0,0,0,0,0];
    function curve(points, t) {
      const at = clamp(t) * (points.length - 1), i = Math.min(points.length - 2, Math.floor(at));
      return points[i] + (points[i + 1] - points[i]) * (at - i);
    }
    function surface(panel) { return panel.shadowRoot?.querySelector('[part~="content"]') || panel.querySelector("panelmultiview"); }
    function restorePrepared() {
      if (!prepared) return;
      const {node,value,priority} = prepared;
      if (value) node.style.setProperty("opacity",value,priority); else node.style.removeProperty("opacity");
      prepared = null;
    }
    function cancel() {
      for (const animation of animations) animation.cancel();
      animations = []; restorePrepared();
      if (timer) window.clearTimeout(timer);
      timer = 0;
    }
    function frames(content) {
      const rect = content.getBoundingClientRect(), trigger = doc.getElementById("PanelUI-menu-button").getBoundingClientRect();
      const w = Math.max(1,rect.width), h = Math.max(1,rect.height);
      const right = trigger.x + trigger.width/2 >= rect.x + w/2, up = rect.y + h/2 < trigger.y;
      const origin = `${right ? w : 0}px ${up ? h : 0}px`;
      const radius = parseFloat(window.getComputedStyle(content).borderTopLeftRadius) || 20;
      const drop = Math.min(1.85*trigger.height,.3*Math.max(0,h-trigger.height));
      const result = [];
      for (let i=0;i<=36;i++) {
        const progress=i/36, seconds=progress*.46, omega=Math.sqrt(600-23*23);
        // Analytic spring: stiffness 600, damping 46, matching Glisse Menu.
        const t=i===36 ? 1 : clamp(1-Math.exp(-23*seconds)*(Math.cos(omega*seconds)+23/omega*Math.sin(omega*seconds)));
        const dip=t<.4 ? Math.sin(Math.PI*t/.4)**2 : 0, grown=clamp((t-.27)/.73)**1.45;
        const width=trigger.width*(1-.32*dip)+(w-trigger.width)*grown;
        const height=Math.min(h,Math.max(trigger.height*(1-.2*dip)+(h-trigger.height)*grown,
          width*(1+.45*clamp(t/.18)*clamp((.9-t)/.4))));
        const x=(right ? -1 : 1)*.41*trigger.width*curve(inset,t), y=(up ? -1 : 1)*drop*curve(fall,t);
        const angle=(right!==up ? 1 : -1)*curve(tilt,t);
        result.push({offset:progress,transformOrigin:origin,
          transform:i===36 ? "none" : `translate(${x}px, ${y}px) rotate(${angle}deg) scale(${width/w}, ${height/h})`,
          borderRadius:`${radius+(Math.min(w,h)/2-radius)*(1-clamp((t-.9)/.09)**2)}px`,opacity:clamp(t/.08)});
      }
      return result;
    }
    function animate(panel, leaving) {
      const content=surface(panel); if (!content) return;
      const shape=frames(content), duration=leaving ? 210 : 460;
      const motion=leaving ? shape.slice().reverse().map((frame,i)=>({...frame,offset:i/(shape.length-1)})) : shape;
      animations.push(content.animate(motion,{duration,easing:"linear",fill:"both"}));
      const items=panel.querySelector("panelmultiview");
      if (items && items!==content) animations.push(items.animate(leaving
        ? [{opacity:1,filter:"none"},{opacity:0,filter:"blur(3px)"}]
        : [{opacity:0,filter:"blur(5px)"},{opacity:0,filter:"blur(4px)",offset:.15},{opacity:1,filter:"none",offset:.7},{opacity:1,filter:"none"}],
        {duration,fill:"both"}));
      if (!leaving) timer=window.setTimeout(()=>{timer=0;cancel();},duration+30);
    }
    const showing=event=>{
      if(event.target.id!=="appMenu-popup" || event.defaultPrevented || !active()) return;
      cancel(); closing=false;
      const node=surface(event.target);
      if(node) {
        prepared={node,value:node.style.getPropertyValue("opacity"),priority:node.style.getPropertyPriority("opacity")};
        node.style.setProperty("opacity","0","important");
      }
    };
    const shown=event=>{if(event.target.id==="appMenu-popup") {restorePrepared();if(active()) animate(event.target,false);}};
    const hiding=event=>{
      if(event.target.id!=="appMenu-popup" || finishing) return;
      if(!active() || skipClose) {cancel();closing=false;return;}
      event.preventDefault(); if(closing) return;
      cancel(); closing=true; animate(event.target,true);
      timer=window.setTimeout(()=>{
        timer=0; finishing=true;
        try {event.target.hidePopup();} finally {finishing=false;closing=false;cancel();}
      },210);
    };
    const hidden=event=>{if(event.target.id==="appMenu-popup") {closing=false;cancel();}};
    const command=event=>{
      if(!event.target.closest?.("#appMenu-popup")) return;
      // Do not delay actions such as Quit or opening modal dialogs.
      skipClose=true;window.setTimeout(()=>{skipClose=false;},0);
    };
    const changed=()=>{
      if(active()) return;
      const panel=doc.getElementById("appMenu-popup"), finish=closing;
      closing=false;cancel();
      if(finish && panel) {finishing=true;try{panel.hidePopup();}finally{finishing=false;}}
    };
    doc.addEventListener("popupshowing",showing);doc.addEventListener("popupshown",shown);
    doc.addEventListener("popuphiding",hiding);doc.addEventListener("popuphidden",hidden);
    doc.addEventListener("command",command,true);
    window.addEventListener("golden-gate-appearance-changed",changed);reduced.addEventListener("change",changed);
    window.addEventListener("unload",()=>{
      cancel();doc.removeEventListener("popupshowing",showing);doc.removeEventListener("popupshown",shown);
      doc.removeEventListener("popuphiding",hiding);doc.removeEventListener("popuphidden",hidden);
      doc.removeEventListener("command",command,true);
      window.removeEventListener("golden-gate-appearance-changed",changed);reduced.removeEventListener("change",changed);
    },{once:true});
  },
});
