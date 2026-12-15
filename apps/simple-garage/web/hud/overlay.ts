// The HUD's moving parts: reticle, the part and box callout with the hands'
// prompt (click: pick up, take off, fit; or why a fit would be refused), the
// checks on fixed parts.
// Everything here is positioned imperatively every frame (no React state at
// 60 fps); the static frame and lists are React (Hud.tsx).
import type { Perception } from "./perception.ts";

// Reference sizes in px at scale 1; every use multiplies by state.scale (hud.css does the same with --u).
const MARGIN = 14;
const BOTTOM_CLEAR = 70;
const MAX_CHECKS = 5;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: HTMLElement) => {
  const node = document.createElement(tag);
  node.className = className;
  parent?.appendChild(node);
  return node;
};
const setText = (node: HTMLElement, text: string) => {
  if (node.textContent !== text) node.textContent = text;
};

export function createOverlay(root: HTMLElement, perception: Perception): () => void {
  const { state } = perception;
  root.replaceChildren();

  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("class", "hud-lines");
  const leader = document.createElementNS(svgNs, "polyline");
  const dot = document.createElementNS(svgNs, "circle");
  svg.append(leader, dot);
  root.appendChild(svg);

  const callout = el("div", "hud-callout", root);
  callout.hidden = true;
  const calloutHead = el("div", "hud-callout-head", callout);
  const calloutName = el("span", "hud-callout-name", calloutHead);
  const calloutMark = el("span", "hud-callout-mark", calloutHead);
  const prompt = el("div", "hud-prompt", callout);
  const promptKey = el("kbd", "", prompt);
  const promptBody = el("span", "hud-prompt-body", prompt);
  const promptText = el("span", "hud-prompt-text", promptBody);
  const promptDetail = el("span", "hud-prompt-detail", promptBody);
  prompt.hidden = true;

  const checks: HTMLElement[] = [];
  for (let i = 0; i < MAX_CHECKS; i++) {
    const node = el("div", "hud-check", root);
    node.hidden = true;
    checks.push(node);
  }

  const reticle = el("div", "hud-reticle", root);
  reticle.hidden = true;
  // The prompt under the reticle on the scrap bin or a spare's empty place (perception's `aim`).
  const aim = el("div", "hud-prompt hud-aim", root);
  const aimKey = el("kbd", "", aim);
  const aimBody = el("span", "hud-prompt-body", aim);
  const aimText = el("span", "hud-prompt-text", aimBody);
  const aimDetail = el("span", "hud-prompt-detail", aimBody);
  aim.hidden = true;
  let aimKeyText = "";

  let calloutSide = 1;
  let calloutSize = { w: 180, h: 52 };
  let calloutScale = 0;
  let appliedScale = 0;
  const hudRoot = root.closest<HTMLElement>(".hud");
  let calloutKey = "";
  let calloutKeyMeasured = "";

  const update = () => {
    const { width, height, scale: s } = state;
    dot.setAttribute("r", (2.5 * s).toFixed(2));
    // The one scale factor of the whole HUD (hud.css reads it); set before anything is measured.
    if (s !== appliedScale && hudRoot) {
      appliedScale = s;
      hudRoot.style.setProperty("--hud-scale", String(+s.toFixed(4)));
    }

    // Reticle
    reticle.hidden = !state.gazeActive;
    if (state.gazeActive) {
      reticle.style.transform = `translate3d(${state.gazePx.x.toFixed(1)}px, ${state.gazePx.y.toFixed(1)}px, 0)`;
      reticle.classList.toggle("tight", state.dwelling);
    }

    // The aim prompt, just below the reticle
    const a = state.gazeActive ? state.aim : null;
    aim.hidden = !a;
    if (a) {
      aim.style.transform = `translate3d(${state.gazePx.x.toFixed(1)}px, ${(state.gazePx.y + 22 * s).toFixed(1)}px, 0) translateX(-50%)`;
      const k = `${a.tone}|${a.key}|${a.text}|${a.detail ?? ""}`;
      if (k !== aimKeyText) {
        aimKeyText = k;
        aim.dataset.tone = a.tone;
        setText(aimKey, a.key ? "Click" : a.tone === "stop" ? "\u2715" : "!");
        aimKey.classList.toggle("sign", !a.key);
        setText(aimText, a.text);
        setText(aimDetail, a.detail ?? "");
        aimDetail.hidden = !a.detail;
      }
    }

    // Callout
    const focus = state.focus;
    const anchor = state.focusAnchor;
    const box = state.focusStock;
    if ((focus || box) && anchor && anchor.x > 0 && anchor.y > 0 && anchor.x < width && anchor.y < height) {
      callout.hidden = false;
      const hands = state.prompt;
      const key =
        `${s}|` +
        (focus ? `${focus.partId}|${state.mark ?? ""}` : `stock:${box!.stockId}`) +
        `|${hands ? `${hands.tone}|${hands.text}|${hands.detail ?? ""}` : ""}`;
      if (key !== calloutKey) {
        calloutKey = key;
        prompt.hidden = !hands;
        if (hands) {
          prompt.dataset.tone = hands.tone;
          // The key as a key cap; a refusal gets a cross, a warning without a key a dot.
          setText(promptKey, hands.key ? "Click" : hands.tone === "stop" ? "\u2715" : "!");
          promptKey.classList.toggle("sign", !hands.key);
          setText(promptText, hands.text);
          setText(promptDetail, hands.detail ?? "");
          promptDetail.hidden = !hands.detail;
        }
        if (focus) {
          setText(calloutName, focus.name);
          calloutMark.dataset.condition = state.mark === "fixed" ? "fixed" : "damaged";
          setText(calloutMark, state.mark ?? "");
          calloutMark.hidden = !state.mark;
        } else if (box) {
          // the glasses know a spare by its shape; its part number is on its tag, for the technician to read
          setText(calloutName, `Spare ${box.what}`);
          calloutMark.hidden = true;
        }
      }
      if (calloutScale !== s || key !== calloutKeyMeasured) {
        calloutScale = s;
        calloutKeyMeasured = key;
        calloutSize = { w: callout.offsetWidth, h: callout.offsetHeight };
      }
      const { w, h } = calloutSize;
      const offsetX = 64 * s;
      const offsetY = -46 * s;
      const fits = (side: number) => {
        const x = side > 0 ? anchor.x + offsetX : anchor.x - offsetX - w;
        return x >= MARGIN * s && x + w <= width - MARGIN * s;
      };
      if (!fits(calloutSide) && fits(-calloutSide)) calloutSide = -calloutSide;
      let x = calloutSide > 0 ? anchor.x + offsetX : anchor.x - offsetX - w;
      // A box's callout stands above its label, clear of the neighbouring boxes.
      let y = box ? anchor.y - 26 * s - h : anchor.y + offsetY - h / 2;
      x = Math.max(MARGIN * s, Math.min(width - MARGIN * s - w, x));
      y = Math.max(48 * s, Math.min(height - BOTTOM_CLEAR * s - h, y));
      callout.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      // Leader: anchor, an elbow, then the label's near edge.
      const ex = calloutSide > 0 ? x : x + w;
      const ey = y + h / 2;
      const elbowX = anchor.x + (ex - anchor.x) * 0.35;
      leader.setAttribute("points", `${anchor.x.toFixed(1)},${anchor.y.toFixed(1)} ${elbowX.toFixed(1)},${ey.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`);
      dot.setAttribute("cx", anchor.x.toFixed(1));
      dot.setAttribute("cy", anchor.y.toFixed(1));
      svg.style.display = "";
    } else {
      callout.hidden = true;
      calloutKey = "";
      svg.style.display = "none";
    }

    // Checks on the fixed parts: centred on the part's projected centre.
    checks.forEach((node, i) => {
      const c = state.checks[i];
      node.hidden = !c;
      if (!c) return;
      node.style.transform = `translate3d(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px, 0)`;
    });
  };

  const off = perception.onUpdate(update);
  return () => {
    off();
    root.replaceChildren();
  };
}
