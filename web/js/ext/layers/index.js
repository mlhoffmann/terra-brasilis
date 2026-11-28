// Map-art extension: tile improvements (Interstates and major highways, railroads, ports, airports),
// military forts and restricted ground, wonders and protected land, and freight trade routes, each as a static layer
// drawn into the cached map (nothing animates; an idle map draws no frames), with a switch in the "Map" menu.
//
// Data: infrastructure.json, military.json, wonders.json and trade.json (loaded eagerly by main.js right after the
// first frame; app.loadData returns the same promise). A missing file (null) leaves its layers off and their switches
// harmless. Defaults: roads, rail, ports & airports, military and wonders on (roads, rail and hubs only from the region
// view in: see each layer's minRpx), trade routes off.
import { createModel } from "./model.js";
import { makeLayers } from "./layers.js";
import { tips } from "./tips.js";

// `has(model)` says whether the toggle's layers have anything to draw: a toggle is listed in the menu only then.
const TOGGLES = [
  { id: "roads", label: "Rodovias", icon: "t-road", def: true, title: "Rodovias principais e secundárias (Natural Earth, como desenho de mapa)", layers: ["roads"],
    has: (m) => !!m.net && (m.data.infrastructure?.roads || []).length > 0 },
  { id: "rail", label: "Ferrovias", icon: "t-rail", def: true, title: "Troncos e linhas secundárias de ferrovia (Natural Earth, como desenho de mapa)", layers: ["rail"],
    has: (m) => !!m.net && (m.data.infrastructure?.rail || []).length > 0 },
  { id: "hubs", label: (m) => (m.ports.length && m.airports.length ? "Portos e aeroportos" : m.ports.length ? "Portos" : "Aeroportos"), icon: (m) => (m.ports.length ? "d-harbor" : "t-airport"), def: true,
    title: (m) => (m.ports.length ? "Portos por tonelagem e aeroportos por passageiros no ano (ANAC)" : "Aeroportos com pelo menos 10 mil passageiros no ano (ANAC)"), layers: ["hubs"],
    has: (m) => m.ports.length > 0 || m.airports.length > 0 },
  { id: "military", label: "Militar", icon: "m-army", def: true, title: "Instalações militares como fortes; as maiores áreas como terreno restrito", layers: ["forts", "restricted", "plates"],
    has: (m) => m.installations.length > 0 || m.ranges.length > 0 },
  { id: "wonders", label: "Maravilhas", icon: "w-landmark", def: true, title: "Unidades de conservação mais visitadas, universidades de pesquisa e Patrimônio Mundial da Unesco", layers: ["wonders", "protected", "plates"],
    has: (m) => m.wonders.length > 0 },
  { id: "trade", label: "Rotas de comércio", icon: "t-trade", def: false, title: "Os maiores fluxos de carga entre estados", layers: ["trade"],
    has: (m) => m.routes.length > 0 },
];

export function install(app) {
  const model = createModel(app.w);
  const on = Object.fromEntries(TOGGLES.map((t) => [t.id, t.def]));
  const layers = makeLayers(model, on, { tips, app });
  for (const l of layers) app.registerStaticLayer(l);

  // A toggle is registered only while its layers have data (this edition has no ports, military.json or trade.json),
  // so the menu and its count never list a switch that does nothing. Re-checked each time a data file arrives.
  const removers = new Map();
  const val = (v) => (typeof v === "function" ? v(model) : v);
  const syncToggles = () => {
    for (const t of TOGGLES) {
      const has = !!t.has(model);
      if (has) {
        // (re-adding with the same id replaces the toggle, so a label that depends on the data stays right)
        removers.set(t.id, app.ui.addMapToggle({
          id: t.id, label: val(t.label), icon: val(t.icon), title: val(t.title), default: t.def,
          get: () => on[t.id],
          set: (v) => {
            on[t.id] = !!v;
            app.requestDraw();
          },
        }));
      } else if (removers.has(t.id)) {
        removers.get(t.id)();
        removers.delete(t.id);
      }
    }
  };

  const apply = (name, data) => {
    model.setData(name, data);
    syncToggles();
    app.requestDraw();
  };
  for (const name of ["infrastructure", "military", "wonders", "trade"]) {
    if (app.data[name] !== undefined) apply(name, app.data[name]);
    else app.loadData(name).then((d) => apply(name, d), (err) => console.warn(`map layers: ${name} failed to load`, err));
  }

  // For debugging and the gallery: the model and switches.
  app.mapArt = { model, on, layers };
}
