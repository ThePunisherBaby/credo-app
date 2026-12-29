// views/prayer.js — Oración: Santo Rosario a cualquier hora + Música + Evangelio (Voz Humana) + Muro

import { audioEngine } from '../audio-engine.js?v=114';
import { enhanceLiquidGlass } from '../glass.js?v=23';
import { attachSegSpringPills, springMorphPanel, springPopElement } from '../springs.mjs?v=72';

const ART_BY_KEY = {
  rosary: '/icons/art_rosary.jpg',
  music: '/icons/art_music.jpg',
  joyful: '/icons/art_morning.jpg',
  luminous: '/icons/art_gospel.jpg',
  sorrowful: '/icons/art_sorrow.jpg',
  glorious: '/icons/art_glory.jpg',
};

const MYSTERY_DAYS_ORDER = [
  { key: 'joyful', badge: 'Lunes y Sábado', title: 'Misterios Gozosos' },
  { key: 'luminous', badge: 'Jueves', title: 'Misterios Luminosos' },
  { key: 'sorrowful', badge: 'Martes y Viernes', title: 'Misterios Dolorosos' },
  { key: 'glorious', badge: 'Miércoles y Domingo', title: 'Misterios Gloriosos' },
];

const CATHOLIC_PRAYERS = {
  angelus: {
    title: 'El Ángelus',
    badge: 'Tradicional · 6am / 12pm / 6pm',
    body: `V. El Ángel del Señor anunció a María.\nR. Y concibió por obra del Espíritu Santo.\n\nDios te salve, María, llena eres de gracia, el Señor es contigo. Bendita tú eres entre todas las mujeres, y bendito es el fruto de tu vientre, Jesús. Santa María, Madre de Dios, ruega por nosotros, pecadores, ahora y en la hora de nuestra muerte. Amén.\n\nV. He aquí la esclava del Señor.\nR. Hágase en mí según tu palabra.\n\nV. Y el Verbo se hizo carne.\nR. Y habitó entre nosotros.\n\nV. Ruega por nosotros, Santa Madre de Dios.\nR. Para que seamos dignos de alcanzar las promesas de Nuestro Señor Jesucristo. Amén.`,
  },
  reginaCaeli: {
    title: 'Regina Caeli',
    badge: 'Tiempo Pascual',
    body: `V. Reina del cielo, alégrate, aleluya.\nR. Porque el Señor a quien mereciste llevar, aleluya,\nV. Resucitó según su palabra, aleluya.\nR. Ruega al Señor por nosotros, aleluya.\n\nV. Gózate y alégrate, Virgen María, aleluya.\nR. Porque verdaderamente resucitó el Señor, aleluya.`,
  },
  morning: {
    title: 'Ofrecimiento de la Mañana',
    badge: 'Al despertar',
    body: 'Señor Jesús, al comenzar este nuevo día te ofrezco mis pensamientos, palabras, trabajos y alegrías. Acompaña a mi familia, protege a los más necesitados y dame un corazón atento a tu Palabra. Amén.',
  },
  night: {
    title: 'Oración de la Noche',
    badge: 'Antes de descansar',
    body: 'Padre bueno, gracias por los dones de este día. Perdona mis faltas, guarda bajo tu paz mi hogar y concede descanso a quienes sufren en cuerpo o espíritu. En tus manos encomiendo mi descanso. Amén.',
  },
  communion: {
    title: 'Comunión Espiritual',
    badge: 'San Alfonso María de Ligorio',
    body: 'Creo, Jesús mío, que estás real y verdaderamente presente en el Santísimo Sacramento del Altar. Te amo sobre todas las cosas y deseo vivamente recibirte dentro de mi alma; ya que no puedo hacerlo ahora sacramentalmente, ven al menos espiritualmente a mi corazón. Como si ya te hubiese recibido, te abrazo y me uno del todo a Ti. No permitas que jamás me aparte de Ti. Amén.',
  },
};

const PRAYER_CROSS_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v18"/><path d="M6.5 9h11"/></svg>';
const PRAYER_AUDIO_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
const PRAYER_STOP_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>';
const PRAYER_PLUS_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

const PRAYER_PREV_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M6 6h2.2v12H6zm3.8 6 8.7 6V6z"/></svg>';
const PRAYER_NEXT_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M15.8 6H18v12h-2.2zM5.5 18l8.7-6-8.7-6z"/></svg>';
const PRAYER_MUSIC_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';

const FALLBACK_TEXTS = {
  credoLead:
    'Por la señal de la Santa Cruz, de nuestros enemigos, líbranos Señor, Dios nuestro. En el nombre del Padre, y del Hijo, y del Espíritu Santo. Amén. Creo en Dios, Padre Todopoderoso, Creador del cielo y de la tierra...',
  credoResp:
    'Creo en el Espíritu Santo, la santa Iglesia católica, la comunión de los santos, el perdón de los pecados, la resurrección de la carne y la vida eterna. Amén.',
  pnLead:
    'Padre nuestro, que estás en el cielo, santificado sea tu Nombre; venga a nosotros tu Reino; hágase tu voluntad en la tierra como en el cielo.',
  pnResp:
    'Danos hoy nuestro pan de cada día; perdona nuestras ofensas, como también nosotros perdonamos a los que nos ofenden; no nos dejes caer en la tentación, y líbranos del mal. Amén.',
  aveLead:
    'Dios te salve, María, llena eres de gracia, el Señor es contigo. Bendita tú eres entre todas las mujeres, y bendito es el fruto de tu vientre, Jesús.',
  aveResp:
    'Santa María, Madre de Dios, ruega por nosotros, pecadores, ahora y en la hora de nuestra muerte. Amén.',
  gloriaLead: 'Gloria al Padre, y al Hijo, y al Espíritu Santo.',
  gloriaResp:
    'Como era en el principio, ahora y siempre, por los siglos de los siglos. Amén. Oh Jesús mío, perdona nuestros pecados, líbranos del fuego del infierno, lleva al cielo a todas las almas, especialmente a las más necesitadas de tu divina misericordia. Amén.',
  salve:
    'Dios te salve, Reina y Madre de misericordia, vida, dulzura y esperanza nuestra; Dios te salve. Ruega por nosotros, Santa Madre de Dios, para que seamos dignos de alcanzar las promesas de Nuestro Señor Jesucristo. Amén.',
};

function buildFallbackWords(text, startSec, endSec) {
  const paras = String(text || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const tokens = [];
  paras.forEach((p, pIdx) => {
    p.split(/\s+/)
      .filter(Boolean)
      .forEach((w, wIdx) => {
        tokens.push({ w, br: pIdx > 0 && wIdx === 0 });
      });
  });
  if (tokens.length === 0) return [];
  const totalWeight = tokens.reduce((sum, tk) => sum + Math.max(2, tk.w.length), 0);
  const span = Math.max(0.4, endSec - startSec);
  let cur = startSec;
  return tokens.map((tk) => {
    const dur = (Math.max(2, tk.w.length) / totalWeight) * span;
    const out = { w: tk.w, s: cur, e: cur + dur };
    if (tk.br) out.br = true;
    cur += dur;
    return out;
  });
}

function renderLyricsWordsHtml(words, esc) {
  return words
    .map((item) => {
      const br = item.br ? '<span class="rl-break" aria-hidden="true"></span>' : '';
      const safeW = esc(item.w);
      return `${br}<span class="rl-word" data-w="${safeW}" data-s="${Number(item.s).toFixed(3)}" data-e="${Number(item.e).toFixed(3)}">${safeW}</span>`;
    })
    .join(' ');
}

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

// Compute exact mathematical coordinates for all 62 interactive nodes of a real 59-bead Catholic Rosary
// viewBox="0 0 380 474"
function buildRosaryGeometry() {
  const nodes = [];
  const decadeLabels = [];
  const cx = 190;
  const cy = 172;
  const rx = 136;
  const ry = 130;

  // Node 0: Crucifix at bottom of pendant
  nodes.push({ id: 0, kind: 'crucifix', x: cx, y: 440, r: 22, ringR: 25, aria: 'Crucifijo: Señal de la Cruz y Credo' });
  // Nodes 1..5: Vertical introductory pendant (bottom -> up toward centerpiece medal)
  nodes.push({ id: 1, kind: 'large', x: cx, y: 400, r: 7.4, ringR: 13.5, aria: 'Padre Nuestro inicial' });
  nodes.push({ id: 2, kind: 'small', x: cx, y: 382, r: 4.9, ringR: 10.6, aria: '1.ª Avemaría por la Fe' });
  nodes.push({ id: 3, kind: 'small', x: cx, y: 367, r: 4.9, ringR: 10.6, aria: '2.ª Avemaría por la Esperanza' });
  nodes.push({ id: 4, kind: 'small', x: cx, y: 352, r: 4.9, ringR: 10.6, aria: '3.ª Avemaría por la Caridad' });
  nodes.push({ id: 5, kind: 'large', x: cx, y: 334, r: 7.4, ringR: 13.5, aria: 'Gloria al Padre inicial' });

  // 5 Symmetric Decades counter-clockwise around the oval loop (336° arc, 67.2° per decade)
  // Decade 1 starts bottom-right (78°), Decade 3 spans top crown (-90°), Decade 5 finishes bottom-left (110°)
  const startDeg = 78;
  const decSpan = 336 / 5; // 67.2 deg
  for (let d = 0; d < 5; d += 1) {
    const baseId = 6 + d * 11;
    const largeDeg = startDeg - d * decSpan;
    const largeRad = (largeDeg * Math.PI) / 180;
    const lx = cx + rx * Math.cos(largeRad);
    const ly = cy + ry * Math.sin(largeRad);
    nodes.push({
      id: baseId,
      kind: 'large',
      decade: d + 1,
      x: lx,
      y: ly,
      r: 7.6,
      ringR: 13.8,
      aria: `${d + 1}.º Misterio y Padre Nuestro`,
    });

    // Decade numeral label placed cleanly inside the oval beside its large mystery bead
    const lblX = cx + (rx - 22) * Math.cos(largeRad);
    const lblY = cy + (ry - 22) * Math.sin(largeRad);
    decadeLabels.push({ num: `${d + 1}°`, x: lblX, y: lblY });

    // 10 exact small Ave María beads spaced evenly across this decade
    const firstAveDeg = largeDeg - 9.2;
    const lastAveDeg = largeDeg - decSpan + 8.6;
    const stepAve = (lastAveDeg - firstAveDeg) / 9;
    for (let a = 1; a <= 10; a += 1) {
      const aDeg = firstAveDeg + (a - 1) * stepAve;
      const aRad = (aDeg * Math.PI) / 180;
      nodes.push({
        id: baseId + a,
        kind: 'small',
        decade: d + 1,
        ave: a,
        x: cx + rx * Math.cos(aRad),
        y: cy + ry * Math.sin(aRad),
        r: 4.7,
        ringR: 10.6,
        aria: `${d + 1}.º Misterio, Avemaría ${a} de 10`,
      });
    }
  }

  // Node 61: Centerpiece Medal at bottom center of oval loop (La Salve)
  nodes.push({ id: 61, kind: 'medal', x: cx, y: 304, r: 15, ringR: 21.5, aria: 'Medalla Central: La Salve y Bendición Final' });

  const byId = new Map(nodes.map((n) => [n.id, n]));
  return { nodes, byId, decadeLabels, cx, cy, rx, ry };
}

const ROSARY_GEO = buildRosaryGeometry();

function buildFallbackTimeline(mysteryKey, mysteryObj) {
  const mList = mysteryObj?.list || [];
  const steps = [];
  let t = 0;
  const push = (meta, dur, leadRatio = 0.55) => {
    const startSec = t;
    const leaderEndSec = t + dur * leadRatio;
    t += dur;
    steps.push({ stepIndex: steps.length, ...meta, startSec, leaderEndSec, endSec: t });
  };
  push({ nodeId: 0, beadType: 'crucifix', decade: 0, label: 'Crucifijo · Señal de la Cruz y Credo', shortLabel: 'Credo', subtitle: 'Inicio del Santo Rosario', leaderText: FALLBACK_TEXTS.credoLead, responseText: FALLBACK_TEXTS.credoResp }, 48, 0.52);
  push({ nodeId: 1, beadType: 'intro_pn', decade: 0, label: 'Padre Nuestro Inicial', shortLabel: 'Padre Nuestro', subtitle: 'Por las intenciones del Santo Padre', leaderText: FALLBACK_TEXTS.pnLead, responseText: FALLBACK_TEXTS.pnResp }, 26, 0.52);
  push({ nodeId: 2, beadType: 'intro_ave', decade: 0, label: '1.ª Avemaría · Fe', shortLabel: 'Fe', subtitle: 'Por el aumento de nuestra Fe', leaderText: FALLBACK_TEXTS.aveLead, responseText: FALLBACK_TEXTS.aveResp }, 20, 0.55);
  push({ nodeId: 3, beadType: 'intro_ave', decade: 0, label: '2.ª Avemaría · Esperanza', shortLabel: 'Esperanza', subtitle: 'Por el aumento de nuestra Esperanza', leaderText: FALLBACK_TEXTS.aveLead, responseText: FALLBACK_TEXTS.aveResp }, 20, 0.55);
  push({ nodeId: 4, beadType: 'intro_ave', decade: 0, label: '3.ª Avemaría · Caridad', shortLabel: 'Caridad', subtitle: 'Por el aumento de nuestra Caridad', leaderText: FALLBACK_TEXTS.aveLead, responseText: FALLBACK_TEXTS.aveResp }, 20, 0.55);
  push({ nodeId: 5, beadType: 'intro_gloria', decade: 0, label: 'Gloria al Padre', shortLabel: 'Gloria', subtitle: 'Entrada a los 5 Misterios', leaderText: FALLBACK_TEXTS.gloriaLead, responseText: FALLBACK_TEXTS.gloriaResp }, 24, 0.25);
  for (let d = 1; d <= 5; d += 1) {
    const baseNode = 6 + (d - 1) * 11;
    const mFull = mList[d - 1] || `${d}.º Misterio`;
    const mShort = mFull.split('.')[0].trim();
    push({ nodeId: baseNode, beadType: 'mystery_pn', decade: d, beadInDecade: 0, label: `${d}.º Misterio · Padre Nuestro`, shortLabel: `${d}° Misterio`, subtitle: mShort, mysteryTitle: mShort, leaderText: `${mFull}\n\n${FALLBACK_TEXTS.pnLead}`, responseText: FALLBACK_TEXTS.pnResp }, 34, 0.68);
    for (let a = 1; a <= 10; a += 1) {
      push({ nodeId: baseNode + a, beadType: 'ave', decade: d, beadInDecade: a, label: `Avemaría · ${a} de 10`, shortLabel: `Avemaría ${a}/10`, subtitle: mShort, mysteryTitle: mShort, leaderText: FALLBACK_TEXTS.aveLead, responseText: FALLBACK_TEXTS.aveResp }, 18, 0.54);
    }
    push({ nodeId: baseNode + 10, beadType: 'gloria', isGloria: true, decade: d, beadInDecade: 10, label: `Gloria y Jaculatoria · ${d}.º Misterio`, shortLabel: `Gloria (${d}°)`, subtitle: mShort, mysteryTitle: mShort, leaderText: FALLBACK_TEXTS.gloriaLead, responseText: FALLBACK_TEXTS.gloriaResp }, 24, 0.24);
  }
  push({ nodeId: 61, beadType: 'medal', decade: 6, label: 'La Salve y Bendición Final', shortLabel: 'La Salve', subtitle: 'Cierre del Santo Rosario', leaderText: FALLBACK_TEXTS.salve, responseText: '' }, 58, 1);
  return { key: mysteryKey, name: mysteryObj?.name || 'Santo Rosario', totalSec: t, totalSteps: steps.length, steps };
}

function renderDigitalRosarySvg() {
  const { nodes, decadeLabels, cx, cy, rx, ry } = ROSARY_GEO;

  const nodesMarkup = nodes
    .map((n) => {
      if (n.kind === 'crucifix') {
        return `
          <g class="rosary-node rosary-node--crucifix" data-node-id="${n.id}" role="button" tabindex="0" aria-label="${n.aria}">
            <circle cx="${n.x}" cy="${n.y}" r="24" class="rosary-hit" />
            <g class="rosary-cross-shape" transform="translate(${n.x}, ${n.y})">
              <rect x="-4" y="-19" width="8" height="38" rx="3" />
              <rect x="-13" y="-11" width="26" height="8" rx="3" />
            </g>
          </g>
        `;
      }
      if (n.kind === 'medal') {
        return `
          <g class="rosary-node rosary-node--medal" data-node-id="${n.id}" role="button" tabindex="0" aria-label="${n.aria}">
            <circle cx="${n.x}" cy="${n.y}" r="20" class="rosary-hit" />
            <ellipse cx="${n.x}" cy="${n.y}" rx="12.5" ry="15.5" class="rosary-medal-body" />
            <path d="M${n.x} ${n.y - 6.5}v13M${n.x - 4.5} ${n.y - 2}h9" class="rosary-medal-cross" stroke-width="1.7" stroke-linecap="round" fill="none" />
          </g>
        `;
      }
      return `
        <g class="rosary-node rosary-node--${n.kind}" data-node-id="${n.id}" role="button" tabindex="0" aria-label="${n.aria}">
          <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="11.5" class="rosary-hit" />
          <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${n.r}" class="rosary-bead-body" />
        </g>
      `;
    })
    .join('');

  const labelsMarkup = decadeLabels
    .map(
      (l) =>
        `<text x="${l.x.toFixed(1)}" y="${l.y.toFixed(1)}" class="rosary-dec-label" text-anchor="middle" dominant-baseline="central">${l.num}</text>`
    )
    .join('');

  return `
    <div class="rosary-svg-wrap" id="rosarySvgWrap">
      <svg class="rosary-digital-svg" id="rosaryDigitalSvg" viewBox="0 0 380 474" role="img" aria-label="Rosario Católico Digital Interactivo de 59 cuentas">
        <defs>
          <linearGradient id="rosaryRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#0A84FF" />
            <stop offset="100%" stop-color="#38BDF8" />
          </linearGradient>
          <radialGradient id="rosaryPearlLight" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stop-color="#FFFFFF" />
            <stop offset="65%" stop-color="#E6EDF7" />
            <stop offset="100%" stop-color="#C9D5E6" />
          </radialGradient>
          <radialGradient id="rosaryPearlDark" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stop-color="#475569" />
            <stop offset="65%" stop-color="#273449" />
            <stop offset="100%" stop-color="#172030" />
          </radialGradient>
          <radialGradient id="rosaryDoneGrad" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stop-color="#7CC4FF" />
            <stop offset="60%" stop-color="#258BFF" />
            <stop offset="100%" stop-color="#0A66DA" />
          </radialGradient>
          <radialGradient id="rosaryActiveGrad" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stop-color="#93D5FF" />
            <stop offset="55%" stop-color="#0A84FF" />
            <stop offset="100%" stop-color="#0055C4" />
          </radialGradient>
          <filter id="rosaryGlow" x="-60%" y="-60%" width="220%" height="220%">
            <feDropShadow dx="0" dy="0" stdDeviation="4" flood-color="#0A84FF" flood-opacity="0.65" />
          </filter>
        </defs>

        <!-- Delicate chain loop & vertical introductory pendant stem -->
        <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" class="rosary-chain-path" stroke-width="2" />
        <line x1="${cx}" y1="319" x2="${cx}" y2="424" class="rosary-chain-path" stroke-width="2" />

        <!-- Decade numerals 1° to 5° -->
        <g class="rosary-dec-labels" aria-hidden="true">${labelsMarkup}</g>

        <!-- All 62 interactive nodes (Crucifix, 5 Tail Beads, 55 Loop Beads, Centerpiece Medal) -->
        <g id="rosaryNodesGroup">${nodesMarkup}</g>

        <!-- Reusable 60fps Sapphire Circular Loading Progress Outline around active bead -->
        <g id="rosaryActiveRingGroup" class="rosary-active-ring-group" pointer-events="none">
          <circle id="rosaryRingTrack" cx="${cx}" cy="440" r="25" fill="none" class="rosary-ring-track" stroke-width="3.2" />
          <circle id="rosaryRingProg" cx="${cx}" cy="440" r="25" fill="none" stroke="url(#rosaryRingGrad)" class="rosary-ring-prog" stroke-width="3.4" stroke-linecap="round" filter="url(#rosaryGlow)" />
        </g>
      </svg>
      <div class="rosary-floating-tip" id="rosaryFloatTip" aria-live="polite">Credo · 0:00</div>
    </div>
  `;
}

export async function mount({ root, app, signal }) {
  const d = app.dict();
  let activeTab = 'rosary';
  let filter = 'recent';
  let liturgy = null;
  let rosaryStatus = null;
  let rosaryTracks = [];
  let intentions = [];
  let audioUnsub = null;
  let selectedMysteryKey = null;
  let timelineCache = new Map();
  let activeTimeline = null;
  let previewStepIdx = 0;
  let lastRenderedStepIdx = -1;
  let lastSpeakingPhase = '';
  let activeWordRanges = [];
  let lastScrolledLineKey = -1;
  let userManualScrollUntil = 0;
  let rafId = null;

  root.innerHTML = `
    <div class="explore-sticky-top">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
        <h1 class="t-title-2" style="margin:0;font-size:1.35rem;letter-spacing:-0.025em">${app.esc(d.prayer.title)}</h1>
      </div>
      <div class="seg-tabs" id="prayerTabs" role="tablist" style="margin-bottom:4px">
        <button type="button" class="seg-tab is-active" data-ptab="rosary" role="tab" aria-selected="true">Rosario</button>
        <button type="button" class="seg-tab" data-ptab="prayers" role="tab" aria-selected="false">Oraciones</button>
        <button type="button" class="seg-tab" data-ptab="wall" role="tab" aria-selected="false">Intenciones</button>
      </div>
    </div>

    <div class="prayer-desktop-grid">
      <div class="prayer-main-col">
        <div id="prayerTabRosary" class="prayer-tab-pane">
          <div class="rosary-top-pair">
            <div class="skeleton" style="height:98px;border-radius:24px"></div>
            <div class="skeleton" style="height:98px;border-radius:24px"></div>
          </div>
        </div>

        <div id="prayerTabPrayers" class="prayer-tab-pane" hidden>
          <div class="liturgy-card"><div class="skeleton" style="height:220px"></div></div>
        </div>
      </div>

      <div class="prayer-right-stack">
        <div id="rosaryGuideMountDesk" class="rosary-guide-mount-desk"></div>

        <div id="prayerTabWall" class="prayer-tab-pane prayer-wall-col" hidden>
          <div class="prayer-wall-desk-head">
            <div>
              <h2 class="t-title-2" style="margin:0;font-size:1.2rem">Intenciones</h2>
              <p class="t-caption" style="margin:2px 0 0">Comunidad unida en oración</p>
            </div>
            <button type="button" class="btn btn-gold btn-sm prayer-desk-ask-btn" id="openPrayerDeskBtn">
              ${PRAYER_PLUS_SVG}
              <span>${app.esc(d.prayer.askPrayer)}</span>
            </button>
          </div>
          <div class="chip-row" id="prayerFilterChips" role="tablist">
            <button type="button" class="chip is-active" data-pf="recent">${app.esc(d.prayer.filters.recent)}</button>
            <button type="button" class="chip" data-pf="urgent">${app.esc(d.prayer.filters.urgent)}</button>
            <button type="button" class="chip" data-pf="mine">${app.esc(d.prayer.filters.mine)}</button>
          </div>
          <section class="prayer-list" id="prayerList">
            <div class="card"><div class="skeleton" style="height:110px"></div></div>
          </section>
        </div>
      </div>
    </div>

    <div class="prayer-fab-anchor" id="prayerFabWrap" hidden>
      <div class="lg lg-fab" id="prayerFabGlass">
        <div class="lg__shadow" aria-hidden="true"></div>
        <div class="lg__glass" aria-hidden="true"></div>
        <div class="lg__rim" aria-hidden="true"></div>
        <div class="lg__glow" aria-hidden="true"></div>
        <div class="lg__content">
          <button type="button" class="fab-btn" id="openPrayerModalBtn">
            ${PRAYER_PLUS_SVG}
            <span>${app.esc(d.prayer.askPrayer)}</span>
          </button>
        </div>
      </div>
    </div>
  `;

  enhanceLiquidGlass(root.querySelector('#prayerFabGlass'));
  attachSegSpringPills(root);

  const rosaryHost = root.querySelector('#prayerTabRosary');
  const prayersHost = root.querySelector('#prayerTabPrayers');
  const wallHost = root.querySelector('#prayerTabWall');
  const guideMountDesk = root.querySelector('#rosaryGuideMountDesk');
  const prayerList = root.querySelector('#prayerList');
  const fabWrap = root.querySelector('#prayerFabWrap');

  function placeGuideCard() {
    const card = root.querySelector('#rosaryGuideMountMob #rosaryGuideCard') || root.querySelector('#rosaryGuideCard');
    const mobMount = root.querySelector('#rosaryGuideMountMob');
    if (!card) return;
    const isDesktopTwoCol = window.innerWidth >= 1080;
    if (isDesktopTwoCol && guideMountDesk) {
      guideMountDesk.hidden = activeTab !== 'rosary';
      if (card.parentElement !== guideMountDesk) guideMountDesk.replaceChildren(card);
    } else if (mobMount) {
      if (guideMountDesk) guideMountDesk.hidden = true;
      if (card.parentElement !== mobMount) mobMount.replaceChildren(card);
    }
  }

  const syncWallVisibility = () => {
    const isDesktopTwoCol = window.innerWidth >= 1080;
    wallHost.hidden = !isDesktopTwoCol && activeTab !== 'wall';
    fabWrap.hidden = isDesktopTwoCol || activeTab !== 'wall';
    placeGuideCard();
  };
  syncWallVisibility();
  window.addEventListener('resize', syncWallVisibility, { signal });

  function makeSlotChannel(slotKey, label, subLabel) {
    const idMap = { today: 9010, joyful: 9011, sorrowful: 9012, glorious: 9013, luminous: 9014, music: 9002 };
    const cover = ART_BY_KEY[slotKey] || ART_BY_KEY.rosary;
    return {
      id: idMap[slotKey] || 9015,
      slug: `rosario-${slotKey}`,
      name: label,
      tagline: subLabel || 'Disponible a cualquier hora · Voz humana y música',
      current_program: subLabel || label,
      frequency: slotKey === 'music' ? 'MÚSICA DE ORACIÓN' : 'SANTO ROSARIO',
      city: 'Credo Oración',
      accent_color: '#007AFF',
      cover_url: cover,
      stream_url: `/api/v1/rosary/audio/${encodeURIComponent(slotKey)}`,
    };
  }

  function getSelectedMysteryMeta() {
    const allM = rosaryStatus?.all_mysteries || {};
    const fallbackKey = rosaryStatus?.mystery?.key || 'joyful';
    const key = selectedMysteryKey && allM[selectedMysteryKey] ? selectedMysteryKey : fallbackKey;
    return { key, meta: allM[key] || rosaryStatus?.mystery || { key, name: 'Misterios de Hoy', daysLabel: '', list: [] } };
  }

  function ensureTimelineFor(mKey) {
    const allM = rosaryStatus?.all_mysteries || {};
    const meta = allM[mKey] || rosaryStatus?.mystery || { key: mKey, name: 'Santo Rosario', list: [] };
    if (timelineCache.has(mKey)) {
      activeTimeline = timelineCache.get(mKey);
      return;
    }
    // Instant local fallback while real millisecond server timeline loads
    activeTimeline = buildFallbackTimeline(mKey, meta);
    fetch(`/api/v1/rosary/timeline/${encodeURIComponent(mKey)}`, { signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (signal.aborted || !data || !Array.isArray(data.steps) || data.steps.length === 0) return;
        timelineCache.set(mKey, data);
        if (getSelectedMysteryMeta().key === mKey) {
          activeTimeline = data;
          lastRenderedStepIdx = -1;
          updateLiveRosaryVisuals(true);
        }
      })
      .catch(() => {});
  }

  function isSelectedMysteryLoadedInAudio() {
    const st = audioEngine.getState();
    const { key } = getSelectedMysteryMeta();
    const slug = st.channel?.slug || '';
    const todayKey = rosaryStatus?.mystery?.key || 'joyful';
    return (
      slug === `rosario-${key}` ||
      (slug === 'rosario-today' && key === todayKey) ||
      (st.channel?.offline_rosary_key && st.channel.offline_rosary_key === key)
    );
  }

  function startOrSeekMystery(key, startSec = 0) {
    const allM = rosaryStatus?.all_mysteries || {};
    const m = allM[key] || rosaryStatus?.mystery || { name: 'Misterios de Hoy', daysLabel: '' };
    const ch = makeSlotChannel(
      key,
      `Santo Rosario · ${m.name || 'Santo Rosario'}`,
      `${m.daysLabel || 'Rosario guiado'} · Voz Humana y Música de Paz`
    );
    audioEngine.playRosaryAt(ch, startSec);
  }

  function findStepIndexForTime(tl, sec) {
    if (!tl?.steps?.length) return 0;
    const t = Math.max(0, Number(sec) || 0);
    for (let i = 0; i < tl.steps.length; i += 1) {
      if (t < tl.steps[i].endSec) return i;
    }
    return tl.steps.length - 1;
  }

  function findStepIndexForNodeId(tl, nodeId) {
    if (!tl?.steps?.length) return 0;
    const idx = tl.steps.findIndex((s) => Number(s.nodeId) === Number(nodeId));
    return idx >= 0 ? idx : 0;
  }

  function updateLiveRosaryVisuals(forceStepUpdate = false) {
    const svg = root.querySelector('#rosaryDigitalSvg');
    if (!svg || !activeTimeline?.steps?.length) return;

    const tl = activeTimeline;
    const audioSt = audioEngine.getState();
    const loadedHere = isSelectedMysteryLoadedInAudio();
    const pb = audioEngine.getPlaybackTime();

    let stepIdx = Math.max(0, Math.min(previewStepIdx, tl.steps.length - 1));
    let elapsedInStep = 0;
    let stepDuration = Math.max(1, (tl.steps[stepIdx]?.endSec || 18) - (tl.steps[stepIdx]?.startSec || 0));
    let progress = 0.25; // clean welcoming indicator when paused at start
    let speakingPhase = 'idle';

    if (loadedHere && pb.offlineNodeId != null) {
      stepIdx = findStepIndexForNodeId(tl, pb.offlineNodeId);
      previewStepIdx = stepIdx;
      stepDuration = Math.max(1, pb.duration || 18);
      elapsedInStep = Math.max(0, pb.currentTime || 0);
      progress = Math.max(0, Math.min(1, elapsedInStep / stepDuration));
      speakingPhase = audioSt.playing ? 'leader' : 'idle';
    } else if (loadedHere && (audioSt.playing || pb.currentTime > 0.15)) {
      stepIdx = findStepIndexForTime(tl, pb.currentTime);
      previewStepIdx = stepIdx;
      const stp = tl.steps[stepIdx];
      stepDuration = Math.max(0.5, stp.endSec - stp.startSec);
      elapsedInStep = Math.max(0, Math.min(stepDuration, pb.currentTime - stp.startSec));
      progress = Math.max(0, Math.min(1, elapsedInStep / stepDuration));
      if (audioSt.playing) {
        speakingPhase = pb.currentTime < (stp.leaderEndSec || stp.endSec) ? 'leader' : 'response';
      }
    }

    const step = tl.steps[stepIdx];
    const geoNode = ROSARY_GEO.byId.get(Number(step.nodeId)) || ROSARY_GEO.nodes[0];

    // 1. Update 60fps Sapphire Circular Loading Outline around active bead
    const ringTrack = svg.querySelector('#rosaryRingTrack');
    const ringProg = svg.querySelector('#rosaryRingProg');
    if (ringTrack && ringProg && geoNode) {
      const ringR = geoNode.ringR || 11;
      const circum = 2 * Math.PI * ringR;
      const nx = geoNode.x.toFixed(1);
      const ny = geoNode.y.toFixed(1);
      if (forceStepUpdate || stepIdx !== lastRenderedStepIdx) {
        ringTrack.setAttribute('cx', nx);
        ringTrack.setAttribute('cy', ny);
        ringTrack.setAttribute('r', String(ringR));
        ringProg.setAttribute('cx', nx);
        ringProg.setAttribute('cy', ny);
        ringProg.setAttribute('r', String(ringR));
        ringProg.setAttribute('transform', `rotate(-90 ${nx} ${ny})`);
        ringProg.setAttribute('stroke-dasharray', circum.toFixed(2));
      }
      const dashOffset = circum * (1 - progress);
      ringProg.setAttribute('stroke-dashoffset', dashOffset.toFixed(2));
    }

    // 2. Update floating bead pill position & live elapsed clock
    const floatTip = root.querySelector('#rosaryFloatTip');
    if (floatTip && geoNode) {
      const timeLabel = loadedHere && (audioSt.playing || pb.currentTime > 0.15) ? ` · ${fmtClock(elapsedInStep)}` : '';
      floatTip.textContent = `${step.shortLabel || step.label}${timeLabel}`;
      const xPct = (geoNode.x / 380) * 100;
      const yPct = (geoNode.y / 474) * 100;
      floatTip.style.left = `${Math.max(18, Math.min(82, xPct)).toFixed(1)}%`;
      floatTip.style.top = `${Math.max(6, yPct - 7.5).toFixed(1)}%`;
    }

    // 3. Update live progress bar & timer inside Guía de Oración en Vivo
    const barFill = root.querySelector('#rosaryGuideBarFill');
    const timerEl = root.querySelector('#rosaryGuideTimer');
    if (barFill) barFill.style.width = `${(progress * 100).toFixed(1)}%`;
    if (timerEl) timerEl.textContent = `${fmtClock(elapsedInStep)} / ${fmtClock(stepDuration)}`;

    // 4. Rewrite bead done/current classes & render Spotify word-by-word lyrics when active step changes
    const stepChanged = forceStepUpdate || stepIdx !== lastRenderedStepIdx;
    if (stepChanged) {
      lastRenderedStepIdx = stepIdx;
      lastScrolledLineKey = -1;
      userManualScrollUntil = 0;
      const completedNodeIds = new Set();
      for (let i = 0; i < stepIdx; i += 1) {
        completedNodeIds.add(Number(tl.steps[i].nodeId));
      }
      const activeNodeId = Number(step.nodeId);
      svg.querySelectorAll('.rosary-node').forEach((g) => {
        const nid = Number(g.dataset.nodeId);
        g.classList.toggle('is-current', nid === activeNodeId);
        g.classList.toggle('is-done', nid !== activeNodeId && completedNodeIds.has(nid));
      });

      const badgeTop = root.querySelector('#rosaryStudioTopBadge');
      if (badgeTop) {
        const { meta } = getSelectedMysteryMeta();
        let shortBadge = step.mysteryTitle || step.subtitle || meta.daysLabel || 'Santo Rosario';
        if (shortBadge.length > 56) shortBadge = `${shortBadge.slice(0, 54).trimEnd()}…`;
        badgeTop.textContent = step.mysteryTitle ? shortBadge : `${meta.name || 'Santo Rosario'} · ${shortBadge}`;
      }

      const stepBadge = root.querySelector('#rosaryGuideStepBadge');
      const stepLabel = root.querySelector('#rosaryGuideStepLabel');
      const leadBlock = root.querySelector('#rosaryGuideLeaderBlock');
      const respBlock = root.querySelector('#rosaryGuideResponseBlock');
      const leadEl = root.querySelector('#rosaryGuideLeader');
      const respEl = root.querySelector('#rosaryGuideResponse');
      if (stepBadge) stepBadge.textContent = `Paso ${stepIdx + 1} de ${tl.steps.length} · ${step.label}`;
      if (stepLabel) stepLabel.textContent = step.label;

      const leadWords =
        Array.isArray(step.leaderWords) && step.leaderWords.length > 0
          ? step.leaderWords
          : buildFallbackWords(step.leaderText, step.startSec, step.leaderEndSec || step.endSec);
      const respWords =
        Array.isArray(step.responseWords) && step.responseWords.length > 0
          ? step.responseWords
          : step.responseText
          ? buildFallbackWords(step.responseText, step.leaderEndSec || step.startSec, step.endSec)
          : [];

      if (leadEl) {
        leadEl.innerHTML = renderLyricsWordsHtml(leadWords, app.esc);
        if (leadBlock) leadBlock.hidden = leadWords.length === 0;
      }
      if (respEl) {
        respEl.innerHTML = renderLyricsWordsHtml(respWords, app.esc);
        if (respBlock) respBlock.hidden = respWords.length === 0;
      }

      const guideBox = root.querySelector('#rosaryGuideText');
      if (guideBox) guideBox.scrollTop = 0;

      activeWordRanges = Array.from(root.querySelectorAll('#rosaryGuideCard .rl-word')).map((el) => ({
        el,
        s: Number(el.dataset.s) || 0,
        e: Number(el.dataset.e) || 0,
      }));
    }

    // 5. Spotify / Apple Music 60fps word-by-word progressive sweep
    const guideBox = root.querySelector('#rosaryGuideText');
    const isLiveLyrics = loadedHere && (audioSt.playing || pb.currentTime > 0.15);
    if (guideBox) guideBox.classList.toggle('is-preview', !isLiveLyrics);

    if (speakingPhase !== lastSpeakingPhase || stepChanged) {
      lastSpeakingPhase = speakingPhase;
      const leadTag = root.querySelector('#rosaryLeaderRole');
      const respTag = root.querySelector('#rosaryResponseRole');
      if (leadTag) leadTag.classList.toggle('is-speaking', speakingPhase === 'leader');
      if (respTag) respTag.classList.toggle('is-speaking', speakingPhase === 'response');
    }

    if (activeWordRanges.length > 0) {
      let nowT = -1;
      if (loadedHere && pb.offlineNodeId != null) {
        nowT = step.startSec + progress * Math.max(0.5, step.endSec - step.startSec);
      } else if (isLiveLyrics) {
        nowT = pb.currentTime;
      }

      let curNowIdx = -1;
      let lastSungIdx = -1;
      for (let i = 0; i < activeWordRanges.length; i += 1) {
        const w = activeWordRanges[i];
        if (!isLiveLyrics) {
          w.el.classList.remove('is-sung', 'is-now');
          w.el.style.removeProperty('--wp');
        } else if (nowT >= w.e) {
          lastSungIdx = i;
          if (!w.el.classList.contains('is-sung')) w.el.classList.add('is-sung');
          if (w.el.classList.contains('is-now')) w.el.classList.remove('is-now');
          w.el.style.setProperty('--wp', '100%');
        } else if (nowT >= w.s) {
          curNowIdx = i;
          if (w.el.classList.contains('is-sung')) w.el.classList.remove('is-sung');
          if (!w.el.classList.contains('is-now')) w.el.classList.add('is-now');
          const pct = Math.max(0, Math.min(100, Math.round(((nowT - w.s) / Math.max(0.05, w.e - w.s)) * 100)));
          w.el.style.setProperty('--wp', `${pct}%`);
        } else {
          if (w.el.classList.contains('is-sung')) w.el.classList.remove('is-sung');
          if (w.el.classList.contains('is-now')) w.el.classList.remove('is-now');
          w.el.style.setProperty('--wp', '0%');
        }
      }

      // True Spotify-style line auto-scroll using getBoundingClientRect (immune to offsetParent bugs)
      const trackIdx = curNowIdx >= 0 ? curNowIdx : lastSungIdx;
      if (
        isLiveLyrics &&
        trackIdx >= 0 &&
        Date.now() > userManualScrollUntil &&
        guideBox &&
        guideBox.scrollHeight > guideBox.clientHeight + 8
      ) {
        const activeEl = activeWordRanges[trackIdx].el;
        const elRect = activeEl.getBoundingClientRect();
        const boxRect = guideBox.getBoundingClientRect();
        if (boxRect.height > 20) {
          const relTop = elRect.top - boxRect.top + guideBox.scrollTop;
          const lineKey = Math.round(relTop / 12);
          if (lineKey !== lastScrolledLineKey) {
            lastScrolledLineKey = lineKey;
            const targetScroll = Math.max(0, relTop - guideBox.clientHeight * 0.34);
            guideBox.scrollTo({ top: targetScroll, behavior: 'smooth' });
          }
        }
      }
    }
  }

  function startSyncLoop() {
    if (rafId !== null) return;
    const tick = () => {
      if (signal.aborted) {
        rafId = null;
        return;
      }
      if (activeTab === 'rosary') {
        updateLiveRosaryVisuals(false);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function renderRosary() {
    if (!rosaryStatus) return;
    const audioSt = audioEngine.getState();
    const curSlug = audioSt.channel?.slug || '';
    const todayKey = rosaryStatus.mystery?.key || 'joyful';

    // Sync selectedMysteryKey with currently playing rosary channel if any
    if (!selectedMysteryKey) {
      const mMatch = curSlug.match(/^rosario-(joyful|luminous|sorrowful|glorious)$/);
      selectedMysteryKey = mMatch ? mMatch[1] : todayKey;
    }
    const { key: curKey, meta: mystery } = getSelectedMysteryMeta();
    ensureTimelineFor(curKey);

    const isPlayingSelectedNow = audioSt.playing && isSelectedMysteryLoadedInAudio();
    const isPlayingBgMusic =
      audioSt.playing && (curSlug === 'rosario-music' || curSlug === 'credo-musica-oracion');

    const schedule = rosaryStatus.schedule_hours || ['7:00 AM', '2:00 PM', '4:00 PM', '8:00 PM'];
    const canManageAudio = Boolean(app.user?.is_ceo || app.user?.ecclesiastical_rank === 'admin');
    const calendar = rosaryStatus.weekly_calendar || [
      { day: 'Lunes y Sábado', mystery: 'Misterios Gozosos' },
      { day: 'Martes y Viernes', mystery: 'Misterios Dolorosos' },
      { day: 'Miércoles y Domingo', mystery: 'Misterios Gloriosos' },
      { day: 'Jueves', mystery: 'Misterios Luminosos' },
    ];

    const hPlayIcon = (playing, size = 20) =>
      playing
        ? `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.5" height="14" rx="1.6"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.6"/></svg>`
        : `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>`;

    const shortPillNames = {
      joyful: 'Gozosos',
      luminous: 'Luminosos',
      sorrowful: 'Dolorosos',
      glorious: 'Gloriosos',
    };

    rosaryHost.innerHTML = `
      <section class="rosary-studio-hero rosary-digital-stage">
        <div class="rosary-studio-top">
          <span class="rosary-studio-badge" id="rosaryStudioTopBadge">${app.esc(mystery.name || 'Santo Rosario')} · ${app.esc(mystery.daysLabel || 'Hoy')}</span>
        </div>

        ${renderDigitalRosarySvg()}

        <div class="rosary-mystery-pills" role="tablist" aria-label="Elegir Misterios del Rosario">
          ${MYSTERY_DAYS_ORDER.map((item) => {
            const active = item.key === curKey;
            const isToday = item.key === todayKey;
            return `
              <button type="button" class="rosary-mystery-pill${active ? ' is-active' : ''}" data-select-mystery="${app.esc(item.key)}" role="tab" aria-selected="${active}">
                <span>${app.esc(shortPillNames[item.key] || item.title)}</span>
                ${isToday ? '<span class="rosary-today-dot" title="Misterio de hoy"></span>' : ''}
              </button>
            `;
          }).join('')}
        </div>
        <p class="rosary-learn-hint">Toca cualquier cuenta para aprender o saltar a esa oración</p>

        <div id="rosaryGuideMountMob" class="rosary-guide-mount-mob">
          <section class="rosary-guide-card" id="rosaryGuideCard" aria-label="Guía de Oración en Vivo">
            <div class="rosary-guide-head">
              <strong>Guía de Oración en Vivo</strong>
              <span class="rosary-guide-step-badge" id="rosaryGuideStepBadge">Paso 1 de 62</span>
            </div>
            <div class="rosary-guide-subrow">
              <span class="rosary-guide-label" id="rosaryGuideStepLabel">Crucifijo · Señal de la Cruz y Credo</span>
              <span class="rosary-guide-timer" id="rosaryGuideTimer">0:00 / 0:48</span>
            </div>
            <div class="rosary-guide-bar" aria-hidden="true">
              <div class="rosary-guide-bar-fill" id="rosaryGuideBarFill" style="width:25%"></div>
            </div>
            <div class="rosary-guide-text is-preview" id="rosaryGuideText">
              <div class="rl-block" id="rosaryGuideLeaderBlock">
                <span class="rl-role-tag" id="rosaryLeaderRole">Guía</span>
                <p class="rosary-guide-para rosary-guide-para--leader" id="rosaryGuideLeader"></p>
              </div>
              <div class="rl-block" id="rosaryGuideResponseBlock">
                <span class="rl-role-tag" id="rosaryResponseRole">Respuesta</span>
                <p class="rosary-guide-para rosary-guide-para--response" id="rosaryGuideResponse"></p>
              </div>
            </div>
            <div class="rosary-transport-bar">
              <div class="rosary-transport-main">
                <button type="button" class="rosary-tr-btn" id="rosaryPrevBeadBtn" aria-label="Cuenta anterior">${PRAYER_PREV_SVG}</button>
                <button type="button" class="rosary-tr-play${isPlayingSelectedNow ? ' is-playing' : ''}" id="rosaryMainPlayBtn" aria-label="${isPlayingSelectedNow ? 'Pausar Rosario' : 'Rezar Rosario ahora'}">
                  ${hPlayIcon(isPlayingSelectedNow, 22)}
                </button>
                <button type="button" class="rosary-tr-btn" id="rosaryNextBeadBtn" aria-label="Siguiente cuenta">${PRAYER_NEXT_SVG}</button>
              </div>
              <button type="button" class="rosary-music-pill${isPlayingBgMusic ? ' is-playing' : ''}" id="playBgMusicBtn">
                ${PRAYER_MUSIC_SVG}
                <span>${isPlayingBgMusic ? 'Pausar música' : 'Música sacra'}</span>
              </button>
            </div>
          </section>
        </div>
      </section>

      <section class="mystery-cal stagger-in" style="--stagger-i:2;margin-bottom:var(--s-4)">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <strong class="t-headline" style="margin:0">Calendario semanal y horarios sugeridos</strong>
          <span class="t-caption" style="color:var(--gold-text);font-weight:700">${app.esc(schedule.join(' · '))}</span>
        </div>
        <div class="mystery-cal-rows">
          ${calendar.map((row) => {
            const label = row.mysteryName ? `Misterios ${row.mysteryName}` : (row.mystery || '');
            const isTodayRow = Boolean(row.is_today) || String(label).toLowerCase() === String(rosaryStatus.mystery?.name || '').toLowerCase();
            return `
              <div class="mystery-cal-row${isTodayRow ? ' is-today' : ''}">
                <span>${app.esc(row.day)}</span>
                <span>${app.esc(label)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <div class="card" style="margin-bottom:var(--s-4)">
        <div class="section-bar" style="margin-top:0">
          <h3 class="t-title-3">Los 5 Misterios (${app.esc(mystery.name || '')})</h3>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px">
          ${(mystery.list || []).map((line, i) => `
            <div class="rosary-mystery-item" style="align-items:center;justify-content:space-between">
              <div style="display:flex;gap:12px;align-items:flex-start;flex:1;min-width:0">
                <span class="rosary-mystery-num">${i + 1}</span>
                <span style="font-size:0.9rem;line-height:1.45">${app.esc(line)}</span>
              </div>
              <button type="button" class="btn btn-sm btn-soft" data-jump-decade="${i + 1}" aria-label="Ir al misterio ${i + 1}">${PRAYER_AUDIO_SVG}</button>
            </div>
          `).join('')}
        </div>
      </div>

      ${canManageAudio ? `
        <div class="card">
          <div class="section-bar" style="margin-top:0">
            <h3 class="t-title-3">Estudio DA · Audio de Oración</h3>
          </div>
          <p class="t-footnote" style="margin-bottom:12px">Sube grabaciones del Rosario o música contemplativa en MP3.</p>
          <form id="rosaryUploadForm" style="display:flex;flex-direction:column;gap:10px">
            <div class="field">
              <label for="ruSlot">Franja de emisión</label>
              <select id="ruSlot" name="slot_type">
                <option value="music">Música de Oración</option>
                <option value="joyful">Misterios Gozosos</option>
                <option value="luminous">Misterios Luminosos</option>
                <option value="sorrowful">Misterios Dolorosos</option>
                <option value="glorious">Misterios Gloriosos</option>
              </select>
            </div>
            <div class="field">
              <label for="ruTitle">Título de la pista</label>
              <input id="ruTitle" name="title" required placeholder="Ej. Santo Rosario · Misterios Gozosos" />
            </div>
            <div class="field">
              <label for="ruFile">Archivo de audio</label>
              <input id="ruFile" type="file" accept="audio/*" hidden required />
              <button type="button" class="credo-upload-zone" id="ruFileZone">
                <span class="credo-upload-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                </span>
                <span class="credo-upload-copy">
                  <strong id="ruFileName">Subir pista de audio desde tu dispositivo</strong>
                  <span>MP3, M4A, WAV, AAC o FLAC</span>
                </span>
                <span class="credo-upload-pill">Elegir</span>
              </button>
            </div>
            <button type="submit" class="btn btn-gold btn-sm">Subir audio</button>
          </form>
          ${rosaryTracks.length > 0 ? `
            <div style="margin-top:14px;display:flex;flex-direction:column;gap:8px">
              ${rosaryTracks.map((tr) => `
                <div class="ios-row" style="padding:8px 0;border-color:var(--sep)">
                  <div>
                    <div class="ios-row-label" style="font-size:0.86rem">${app.esc(tr.title)}</div>
                    <div class="ios-row-sub">${app.esc(tr.slot_type)}</div>
                  </div>
                  <button type="button" class="btn btn-sm btn-soft" data-del-track="${tr.id}">Quitar</button>
                </div>
              `).join('')}
            </div>` : ''}
        </div>
      ` : ''}
    `;

    // Position the Guide Card cleanly (right column on PC >= 1080px, directly beneath SVG on Mobile)
    placeGuideCard();
    lastRenderedStepIdx = -1;
    updateLiveRosaryVisuals(true);
    startSyncLoop();

    // Interactive bead click & keyboard activation (jump directly to that prayer!)
    const handleNodeActivate = (nodeId) => {
      if (!activeTimeline?.steps?.length) return;
      const idx = findStepIndexForNodeId(activeTimeline, nodeId);
      const step = activeTimeline.steps[idx];
      if (!step) return;
      previewStepIdx = idx;
      lastRenderedStepIdx = -1;
      updateLiveRosaryVisuals(true);
      startOrSeekMystery(curKey, step.startSec);
    };

    const svgEl = rosaryHost.querySelector('#rosaryDigitalSvg');
    svgEl?.addEventListener('click', (e) => {
      const nodeEl = e.target.closest('.rosary-node');
      if (!nodeEl) return;
      handleNodeActivate(Number(nodeEl.dataset.nodeId));
    });
    svgEl?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const nodeEl = e.target.closest('.rosary-node');
      if (!nodeEl) return;
      e.preventDefault();
      handleNodeActivate(Number(nodeEl.dataset.nodeId));
    });

    // Mystery selector pills
    rosaryHost.querySelectorAll('[data-select-mystery]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextKey = btn.dataset.selectMystery;
        if (!nextKey || nextKey === selectedMysteryKey) return;
        const wasPlaying = audioEngine.getState().playing && isSelectedMysteryLoadedInAudio();
        selectedMysteryKey = nextKey;
        previewStepIdx = 0;
        lastRenderedStepIdx = -1;
        ensureTimelineFor(nextKey);
        renderRosary();
        if (wasPlaying) startOrSeekMystery(nextKey, 0);
      });
    });

    // Tap any lyric word to jump directly to that exact spoken word (Spotify Lyrics UX)
    const guideTextEl = root.querySelector('#rosaryGuideText');
    guideTextEl?.addEventListener('click', (e) => {
      const wordEl = e.target.closest('.rl-word');
      if (!wordEl) return;
      const targetSec = Number(wordEl.dataset.s);
      if (!Number.isFinite(targetSec)) return;
      userManualScrollUntil = 0;
      lastScrolledLineKey = -1;
      startOrSeekMystery(curKey, targetSec);
    });
    const pauseAutoScroll = () => {
      userManualScrollUntil = Date.now() + 3500;
    };
    guideTextEl?.addEventListener('wheel', pauseAutoScroll, { passive: true });
    guideTextEl?.addEventListener('touchstart', pauseAutoScroll, { passive: true });

    // Transport controls inside Guía de Oración en Vivo
    root.querySelector('#rosaryMainPlayBtn')?.addEventListener('click', () => {
      if (isSelectedMysteryLoadedInAudio()) {
        audioEngine.togglePlay();
      } else {
        const step = activeTimeline?.steps?.[previewStepIdx];
        startOrSeekMystery(curKey, step?.startSec || 0);
      }
    });

    root.querySelector('#rosaryPrevBeadBtn')?.addEventListener('click', () => {
      if (!activeTimeline?.steps?.length) return;
      const nextIdx = Math.max(0, previewStepIdx - 1);
      const step = activeTimeline.steps[nextIdx];
      previewStepIdx = nextIdx;
      lastRenderedStepIdx = -1;
      updateLiveRosaryVisuals(true);
      if (isSelectedMysteryLoadedInAudio()) {
        audioEngine.seekTo(step.startSec);
      } else {
        startOrSeekMystery(curKey, step.startSec);
      }
    });

    root.querySelector('#rosaryNextBeadBtn')?.addEventListener('click', () => {
      if (!activeTimeline?.steps?.length) return;
      const nextIdx = Math.min(activeTimeline.steps.length - 1, previewStepIdx + 1);
      const step = activeTimeline.steps[nextIdx];
      previewStepIdx = nextIdx;
      lastRenderedStepIdx = -1;
      updateLiveRosaryVisuals(true);
      if (isSelectedMysteryLoadedInAudio()) {
        audioEngine.seekTo(step.startSec);
      } else {
        startOrSeekMystery(curKey, step.startSec);
      }
    });

    root.querySelector('#playBgMusicBtn')?.addEventListener('click', () => {
      if (isPlayingBgMusic) {
        audioEngine.togglePlay();
      } else {
        app.playLive(
          makeSlotChannel('music', 'Música de Oración', 'Instrumental y Cantos Contemplativos · Credo'),
          { expandPlayer: false }
        );
      }
    });

    rosaryHost.querySelectorAll('[data-jump-decade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dec = Number(btn.dataset.jumpDecade);
        const nodeId = 6 + (dec - 1) * 11;
        handleNodeActivate(nodeId);
        rosaryHost.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    const uploadForm = rosaryHost.querySelector('#rosaryUploadForm');
    if (uploadForm) {
      const ruFile = rosaryHost.querySelector('#ruFile');
      const ruZone = rosaryHost.querySelector('#ruFileZone');
      const ruName = rosaryHost.querySelector('#ruFileName');
      ruZone?.addEventListener('click', () => ruFile?.click());
      ruFile?.addEventListener('change', () => {
        const f = ruFile.files?.[0];
        if (f && ruName) {
          ruName.textContent = `${f.name} (${(f.size / (1024 * 1024)).toFixed(1)} MB)`;
          ruZone?.classList.add('has-file');
        }
      });
      uploadForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fileInput = rosaryHost.querySelector('#ruFile');
        const file = fileInput?.files?.[0];
        if (!file) return app.toast('Selecciona un archivo MP3');
        try {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Error leyendo archivo'));
            reader.readAsDataURL(file);
          });
          const fd = new FormData(uploadForm);
          const r = await app.api('/api/v1/rosary/tracks', {
            method: 'POST',
            body: {
              slot_type: fd.get('slot_type'),
              title: fd.get('title'),
              data_url: dataUrl,
            },
          });
          if (r.track) rosaryTracks.unshift(r.track);
          app.toast('Pista cargada en la programación 24/7');
          renderRosary();
        } catch (err) {
          app.toast(err.message);
        }
      });
    }

    rosaryHost.querySelectorAll('[data-del-track]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const id = Number(btn.dataset.delTrack);
          await app.api(`/api/v1/rosary/tracks/${id}`, { method: 'DELETE' });
          rosaryTracks = rosaryTracks.filter((t) => t.id !== id);
          renderRosary();
        } catch (err) {
          app.toast(err.message);
        }
      });
    });
  }

  function renderLiturgyAndPrayers() {
    const speaking = audioEngine.getState().gospelSpeaking;
    const isEaster = Boolean(rosaryStatus?.use_regina_caeli);
    const middayPrayer = isEaster ? CATHOLIC_PRAYERS.reginaCaeli : CATHOLIC_PRAYERS.angelus;
    const dailyList = [middayPrayer, CATHOLIC_PRAYERS.morning, CATHOLIC_PRAYERS.night, CATHOLIC_PRAYERS.communion];

    prayersHost.innerHTML = `
      ${liturgy ? `
        <article class="liturgy-card" style="margin-bottom:var(--s-4)">
          <div class="liturgy-toolbar">
            <span class="rank-tag" style="padding:5px 11px">✦ ${app.esc(liturgy.liturgical_season)}</span>
            <button type="button" class="btn btn-sm ${speaking ? 'btn-gold' : 'btn-soft'}" id="gospelSpeakBtn">
              ${speaking ? PRAYER_STOP_SVG + '<span>' + app.esc(d.feed.stopAudio) + '</span>' : PRAYER_AUDIO_SVG + '<span>' + app.esc(d.feed.listenGospel) + '</span>'}
            </button>
          </div>
          <div>
            <p class="t-footnote" style="margin-bottom:4px">${app.esc(liturgy.saint_of_day)}</p>
            <h2 class="t-serif" style="margin:0;font-size:1.35rem;line-height:1.25">${app.esc(liturgy.gospel_title)}</h2>
            <p class="post-scripture-pill" style="margin-top:4px">${app.esc(liturgy.gospel_ref)}</p>
          </div>
          <p class="gospel-prose" id="gospelProse">${app.esc(liturgy.gospel_text)}</p>
          ${liturgy.reflection ? `
            <div style="padding:14px;border-radius:10px;background:var(--surface-2)">
              <strong class="t-footnote" style="text-transform:uppercase;letter-spacing:0.06em;color:var(--gold-text)">${app.esc(d.prayer.reflection)}</strong>
              <p style="margin:6px 0 0;font-size:0.93rem;line-height:1.55">${app.esc(liturgy.reflection)}</p>
            </div>` : ''}
          ${liturgy.first_reading_text ? `
            <details class="liturgy-details">
              <summary>
                <span>${app.esc(d.prayer.firstReading)} · ${app.esc(liturgy.first_reading_ref)}</span>
                <span class="t-caption">▾</span>
              </summary>
              <p class="gospel-prose" style="margin-top:10px">${app.esc(liturgy.first_reading_text)}</p>
              <p class="t-footnote" style="margin-top:12px"><strong>${app.esc(liturgy.psalm_ref)}:</strong> ${app.esc(liturgy.psalm_response)}</p>
            </details>` : ''}
        </article>` : ''}

      <div style="display:flex;flex-direction:column;gap:12px">
        ${dailyList.map((pr, idx) => `
          <details class="card" style="padding:16px" ${idx === 0 ? 'open' : ''}>
            <summary style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:10px;list-style:none">
              <div>
                <strong style="font-size:1rem">${app.esc(pr.title)}</strong>
                <div class="t-caption" style="color:var(--gold-text)">${app.esc(pr.badge)}</div>
              </div>
              <span class="t-caption">▾</span>
            </summary>
            <p style="margin:12px 0 10px;font-size:0.94rem;line-height:1.62;white-space:pre-line">${app.esc(pr.body)}</p>
            <button type="button" class="btn btn-sm btn-soft" data-speak-prayer="${idx}">${PRAYER_AUDIO_SVG}<span>Escuchar con Voz de Estudio</span></button>
          </details>
        `).join('')}
      </div>
    `;

    prayersHost.querySelector('#gospelSpeakBtn')?.addEventListener('click', () => {
      audioEngine.toggleGospelSpeech(
        `${liturgy.gospel_ref}. ${liturgy.gospel_title}. ${liturgy.gospel_text}. ${liturgy.reflection || ''}`,
        app.locale,
        {
          title: liturgy.gospel_title || 'Evangelio del Día',
          artist: liturgy.gospel_ref || 'Lectura Orante · Credo',
          cover_url: ART_BY_KEY.gospel,
        }
      );
    });

    prayersHost.querySelectorAll('[data-speak-prayer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pr = dailyList[Number(btn.dataset.speakPrayer)];
        if (pr) {
          audioEngine.toggleGospelSpeech(`${pr.title}. ${pr.body}`, app.locale, {
            title: pr.title,
            artist: pr.badge || 'Oración Católica · Credo',
            cover_url: ART_BY_KEY.morning,
          });
        }
      });
    });
  }

  function renderIntentions() {
    if (intentions.length === 0) {
      prayerList.innerHTML = `<div class="empty-box">No hay intenciones en este filtro todavía. Comparte la primera petición de oración.</div>`;
      return;
    }
    prayerList.innerHTML = intentions
      .map((it, idx) => {
        const catLabel = d.prayer.categories[it.category] || it.category;
        const deferClass = idx >= 3 ? ' deferred-card' : '';
        return `
          <article class="card prayer-card${deferClass}" data-prayer-id="${it.id}">
            <div class="prayer-head">
              <div>
                <strong style="font-size:0.93rem">${app.esc(it.author_display)}</strong>
                <div class="t-caption">${app.relTime(it.created_at)}</div>
              </div>
              <span class="cat-pill${it.is_urgent ? ' is-urgent' : ''}">${it.is_urgent ? '● ' : ''}${app.esc(catLabel)}</span>
            </div>
            <p class="prayer-body">${app.esc(it.content)}</p>
            <div class="prayer-foot">
              <span class="t-footnote prayer-count-inline" data-prayer-total="${it.id}">${PRAYER_CROSS_SVG}<span>${d.prayer.prayersCount.replace('{n}', String(Number(it.prayers_count) || 0))}</span></span>
              <button type="button" class="pray-candle-btn${it.i_prayed ? ' is-lit' : ''}" data-pray-btn="${it.id}" aria-pressed="${it.i_prayed}">
                ${PRAYER_CROSS_SVG}
                <span>${it.i_prayed ? app.esc(d.prayer.prayedBtn) : app.esc(d.prayer.prayBtn)}</span>
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  async function loadIntentions() {
    prayerList.innerHTML = `<div class="card"><div class="skeleton" style="height:110px"></div></div>`;
    try {
      const qs = new URLSearchParams({
        filter,
        device_key: app.getDeviceKey(),
        limit: '20',
      });
      if (filter === 'parish' && app.linkedParishId) qs.set('unit_id', String(app.linkedParishId));
      const res = await app.api(`/api/v1/prayers/intentions?${qs}`, { signal });
      if (!signal.aborted) {
        intentions = res.intentions || [];
        renderIntentions();
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        prayerList.innerHTML = `<div class="empty-box">${app.esc(err.message)}</div>`;
      }
    }
  }

  const PRAYER_TAB_ORDER = ['rosary', 'prayers', 'wall'];
  root.querySelectorAll('#prayerTabs .seg-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const nextTab = tab.dataset.ptab;
      const dir =
        PRAYER_TAB_ORDER.indexOf(nextTab) !== PRAYER_TAB_ORDER.indexOf(activeTab)
          ? PRAYER_TAB_ORDER.indexOf(nextTab) > PRAYER_TAB_ORDER.indexOf(activeTab)
            ? 1
            : -1
          : 0;
      activeTab = nextTab;
      root.querySelectorAll('#prayerTabs .seg-tab').forEach((t) => {
        const on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', String(on));
      });
      rosaryHost.hidden = activeTab !== 'rosary';
      prayersHost.hidden = activeTab !== 'prayers';
      syncWallVisibility();
      const visibleHost =
        activeTab === 'prayers' ? prayersHost : activeTab === 'wall' ? wallHost : rosaryHost;
      if (dir !== 0) {
        springMorphPanel(visibleHost, { xOffset: dir * 18, yOffset: 10 });
      }
      if (activeTab === 'wall' && !fabWrap.hidden) {
        springPopElement(fabWrap, 1.08);
      }
    });
  });

  root.querySelector('#prayerFilterChips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pf]');
    if (!btn) return;
    if (btn.dataset.pf === 'mine' && !app.user) {
      app.openAuthModal();
      return;
    }
    springPopElement(btn, 1.09);
    filter = btn.dataset.pf;
    root.querySelectorAll('#prayerFilterChips .chip').forEach((c) => c.classList.toggle('is-active', c === btn));
    loadIntentions();
  });

  prayerList.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-pray-btn]');
    if (!btn) return;
    const id = Number(btn.dataset.prayBtn);
    springPopElement(btn, 1.26);
    btn.classList.add('is-lit', 'is-pop');
    setTimeout(() => btn.classList.remove('is-pop'), 500);
    try {
      const res = await app.api(`/api/v1/prayers/intentions/${id}/pray`, {
        method: 'POST',
        body: { device_key: app.getDeviceKey() },
      });
      const item = intentions.find((i) => i.id === id);
      const safeCount = Number(res.prayers_count) || 0;
      if (item) {
        item.prayers_count = safeCount;
        item.i_prayed = true;
      }
      btn.setAttribute('aria-pressed', 'true');
      btn.innerHTML = `${PRAYER_CROSS_SVG}<span>${app.esc(d.prayer.prayedBtn)}</span>`;
      const tot = prayerList.querySelector(`[data-prayer-total="${id}"]`);
      if (tot) tot.innerHTML = `${PRAYER_CROSS_SVG}<span>${d.prayer.prayersCount.replace('{n}', String(safeCount))}</span>`;
      if (res.incremented) app.toast(d.prayer.candleLit);
    } catch (err) {
      app.toast(err.message);
    }
  });

  root.querySelector('#openPrayerDeskBtn')?.addEventListener('click', () => {
    root.querySelector('#openPrayerModalBtn')?.click();
  });

  root.querySelector('#openPrayerModalBtn').addEventListener('click', () => {
    const dlg = app.openModal(
      d.prayer.modalTitle,
      `
      <form id="newPrayerForm" style="display:flex;flex-direction:column;gap:14px">
        <div class="field">
          <label for="prayerCategory">Categoría</label>
          <select id="prayerCategory" name="category">
            <option value="family">${app.esc(d.prayer.categories.family)}</option>
            <option value="health">${app.esc(d.prayer.categories.health)}</option>
            <option value="urgent">${app.esc(d.prayer.categories.urgent)}</option>
            <option value="peace">${app.esc(d.prayer.categories.peace)}</option>
            <option value="vocation">${app.esc(d.prayer.categories.vocation)}</option>
            <option value="gratitude">${app.esc(d.prayer.categories.gratitude)}</option>
          </select>
        </div>
        <div class="field">
          <label for="prayerContent">Tu intención</label>
          <textarea id="prayerContent" name="content" placeholder="${app.esc(d.prayer.modalPlaceholder)}" required minlength="6" maxlength="600"></textarea>
        </div>
        <label style="display:flex;align-items:center;gap:10px;min-height:44px;font-size:0.92rem">
          <input type="checkbox" name="is_anonymous" style="width:20px;height:20px;accent-color:var(--gold-bright)" />
          <span>${app.esc(d.prayer.anonymousLabel)}</span>
        </label>
        <label style="display:flex;align-items:center;gap:10px;min-height:44px;font-size:0.92rem">
          <input type="checkbox" name="is_urgent" style="width:20px;height:20px;accent-color:var(--live-red)" />
          <span>${app.esc(d.prayer.urgentLabel)}</span>
        </label>
        <button type="submit" class="btn btn-gold btn-block">${app.esc(d.prayer.submitPrayer)}</button>
      </form>
      `
    );

    dlg.querySelector('#newPrayerForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      try {
        const res = await app.api('/api/v1/prayers/intentions', {
          method: 'POST',
          body: {
            category: fd.get('category'),
            content: fd.get('content'),
            is_anonymous: fd.get('is_anonymous') === 'on',
            is_urgent: fd.get('is_urgent') === 'on',
          },
        });
        if (res.intention) {
          intentions.unshift(res.intention);
          renderIntentions();
        }
        app.closeModal();
        app.toast(d.prayer.prayerAdded);
      } catch (err) {
        app.toast(err.message);
      }
    });
  });

  audioUnsub = audioEngine.subscribe(() => {
    const playBtn = root.querySelector('#rosaryMainPlayBtn');
    const musicBtn = root.querySelector('#playBgMusicBtn');
    if (playBtn && rosaryHost.querySelector('#rosaryDigitalSvg')) {
      const st = audioEngine.getState();
      const playingHere = st.playing && isSelectedMysteryLoadedInAudio();
      const musicHere = st.playing && (st.channel?.slug === 'rosario-music' || st.channel?.slug === 'credo-musica-oracion');
      playBtn.classList.toggle('is-playing', playingHere);
      playBtn.setAttribute('aria-label', playingHere ? 'Pausar Rosario' : 'Rezar Rosario ahora');
      playBtn.innerHTML = playingHere
        ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.5" height="14" rx="1.6"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.6"/></svg>'
        : '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>';
      if (musicBtn) {
        musicBtn.classList.toggle('is-playing', musicHere);
        const sp = musicBtn.querySelector('span');
        if (sp) sp.textContent = musicHere ? 'Pausar música' : 'Música sacra';
      }
      updateLiveRosaryVisuals(false);
    } else {
      renderRosary();
    }
    renderLiturgyAndPrayers();
  });

  app.swr(
    '/api/v1/rosary/status',
    (val) => {
      if (signal.aborted || !val) return;
      rosaryStatus = val.status;
      rosaryTracks = val.tracks || [];
      renderRosary();
    },
    { signal, ttlMs: 30_000 }
  ).catch((err) => {
    if (!signal.aborted && err.name !== 'AbortError' && !rosaryStatus) {
      rosaryHost.innerHTML = `<div class="empty-box">${app.esc(err.message)}</div>`;
    }
  });

  app.swr(
    `/api/v1/prayers/liturgy?lang=${app.locale}`,
    (val) => {
      if (signal.aborted || !val) return;
      liturgy = val.liturgy;
      renderLiturgyAndPrayers();
    },
    { signal, ttlMs: 120_000 }
  ).catch(() => {
    if (!signal.aborted && !liturgy) renderLiturgyAndPrayers();
  });

  loadIntentions();

  return {
    cleanup() {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      if (audioUnsub) audioUnsub();
    },
  };
}
