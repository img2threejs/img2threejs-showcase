// Static, application-owned markup, mounted in the gallery route.
export const markup = `<main id="room" aria-label="EOS M6 lens studio">
      <div id="stage" aria-hidden="true">
        <div id="plinth"></div>
        <div class="shadow" id="body-shade"></div>
        <div class="shadow" id="optic-shade"></div>
        <div id="bloom"></div>
      </div>
      <canvas
        id="scene"
        inert
        tabindex="0"
        aria-label="Interactive 3D camera. Drag or use arrow keys to orbit. Pinch, scroll or press plus or minus to zoom. Two fingers or Shift and drag to pan. Double-click or press Home to fit. Enter opens all parts."
      ></canvas>
      <div inert id="markers" role="group" aria-label="Detail markers">
        <button data-part="finder" aria-label="Inspect electronic viewfinder"><span></span></button>
        <button data-part="dial" aria-label="Inspect mode dial"><span></span></button>
        <button data-part="focus" aria-label="Inspect focus ring"><span></span></button>
      </div>
      <header>
        <a class="brand" href="#/" aria-label="Canon EOS M6 · Back to img2threejs" title="Back to img2threejs">
          <svg viewBox="0 0 225 52" role="img" aria-label="Canon">
            <path id="wordmark" fill-rule="evenodd" />
          </svg>
          <span>EOS M6</span>
        </a>
        <div class="headActions" inert>
          <button id="tour" aria-label="Play tour">
            <span class="play" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M7.8 5.4L18.6 12 7.8 18.6Z" /></svg>
            </span>
            <span id="tour-text">Play tour</span>
          </button>
          <button id="full" class="icon" aria-label="Enter fullscreen" title="Fullscreen">
            <svg viewBox="0 0 24 24"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6" /></svg>
          </button>
        </div>
      </header>
      <footer inert>
        <button id="scan">
          <svg viewBox="0 0 24 24">
            <path
              d="M3 8V5.5Q3 3 5.5 3H9m6 0h3.5Q21 3 21 5.5V8M2 12h20M3 16v2.5Q3 21 5.5 21H9m6 0h3.5Q21 21 21 18.5V16"
            />
          </svg>
          Scan
        </button>
        <div id="dock" role="group" aria-label="Choose a lens">
          <button data-lens="prime" aria-label="EF-M 22mm f/2 STM" aria-pressed="false">
            <canvas aria-hidden="true"></canvas>
            <span>22mm</span>
          </button>
          <button data-lens="kit" aria-label="EF-M 15–45mm f/3.5–6.3 IS STM" aria-pressed="false">
            <canvas aria-hidden="true"></canvas>
            <span>15–45mm</span>
          </button>
          <button data-lens="macro" aria-label="EF 180mm f/3.5L Macro USM" aria-pressed="true">
            <canvas aria-hidden="true"></canvas>
            <span>180mm</span>
          </button>
          <i aria-hidden="true"></i>
          <button id="mount" class="solid">Mount lens</button>
        </div>
        <div class="utilities">
          <button id="minus" class="round" aria-label="Zoom out" title="Zoom out">
            <svg viewBox="0 0 24 24"><path d="M5 12h14" /></svg>
          </button>
          <button id="plus" class="round" aria-label="Zoom in" title="Zoom in">
            <svg viewBox="0 0 24 24"><path d="M5 12h14M12 5v14" /></svg>
          </button>
          <button
            id="tools"
            class="round"
            aria-label="Studio tools"
            aria-expanded="false"
            aria-controls="panel"
            title="Studio tools"
          >
            <svg viewBox="0 0 24 24">
              <path d="M3 6h2m5 0h11M3 12h11m5 0h2M3 18h5m5 0h8" />
              <circle cx="7.5" cy="6" r="2.35" />
              <circle cx="16.5" cy="12" r="2.35" />
              <circle cx="10.5" cy="18" r="2.35" />
            </svg>
          </button>
        </div>
      </footer>
      <button id="fit" hidden>Fit view</button>
      <aside id="panel" hidden></aside>
      <section id="extra" class="presentation" hidden aria-labelledby="extra-title"></section>
      <div id="flash" aria-hidden="true"></div>
      <div id="sr" aria-live="polite" class="visually-hidden"></div>
      <div id="toast" role="status" hidden></div>
      <div id="wait" role="status"><span class="visually-hidden">Preparing the studio…</span></div>
</main>`;
