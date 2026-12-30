/* Garde « Plan de classe » et « Échanges d'heures et sorties » sur l'ordinateur, pour les ouvrir sans internet.

   - Internet d'abord : la page est toujours demandée au site, donc la version la plus récente s'ouvre dès qu'il répond.
   - La copie gardée ne sert que si le site ne répond pas, ou répond par une erreur.
   - Seules les pages ci-dessous sont gardées. Leur programme est chiffré : sans licence vérifiée, une copie ne s'ouvre pas.
   - Aucune donnée d'élève et aucune clé ne passent par ce fichier.

   Pour tout arrêter : publier « hors-ligne-arret.js » à la place de ce fichier, sous le même nom « hors-ligne.js ». */
"use strict";

const PORTEE = new URL("./", self.location.href).pathname;                 // le dossier du site : /plan-de-classe/
const FAMILLE = "hors-ligne:" + PORTEE + ":", RESERVE = FAMILLE + "1";     // le stockage est commun à tout le compte GitHub
const PATIENCE = 3000;                                                     // sans aucune nouvelle du site pendant 3 s : la copie
const PLAFOND = 12000;                                                     // et au plus 12 s en tout, si le téléchargement traîne

/* page demandée -> [nom de la copie, repère écrit dans la page, nom affiché]. Les deux adresses d'Échanges d'heures montrent
   le même programme : une seule copie. */
const PAGES = {
  "": ["index.html", "plan-de-classe", "Plan de classe"],
  "index.html": ["index.html", "plan-de-classe", "Plan de classe"],
  "echanges-heures.html": ["echanges-heures.html", "echanges-heures", "Échanges d’heures et sorties"],
  "echanges-heures-v2.html": ["echanges-heures.html", "echanges-heures", "Échanges d’heures et sorties"],
  "echanges-heures-precedente.html": ["echanges-heures-precedente.html", "echanges-heures", "Échanges d’heures et sorties"]
};

function pageDe(adresse) {
  const u = new URL(adresse);
  if (u.origin !== self.location.origin || !u.pathname.startsWith(PORTEE)) return null;
  const nom = u.pathname.slice(PORTEE.length);
  if (!Object.prototype.hasOwnProperty.call(PAGES, nom)) return null;
  const [copie, repere, titre] = PAGES[nom];
  return { adresse: u.origin + u.pathname, cle: u.origin + PORTEE + copie, repere, titre };
}

/* Une page n'est gardée que si elle est complète et porte son repère : ni page d'erreur, ni portail de connexion Wi-Fi. */
function valable(octets, page) {
  const lire = (a, b) => new TextDecoder().decode(octets.subarray(a, b));
  return lire(0, 12000).includes('<meta name="hors-ligne" content="' + page.repere + '">') && lire(Math.max(0, octets.length - 300)).trimEnd().endsWith("</html>");
}
function reponse(octets, empreinte) {
  const entetes = { "content-type": "text/html; charset=utf-8" };
  if (empreinte) entetes["x-empreinte"] = empreinte;
  return new Response(octets, { status: 200, headers: entetes });
}

/* Demande la page au site. Renvoie { reponse } si le site a bien répondu, ou { erreur } (réponse d'erreur du site).
   signe() est appelé à chaque signe de vie du site. */
async function demander(page, copie, signe, cache) {
  /* « Ai-je toujours la bonne version ? » : l'empreinte de la copie part avec la demande ; si rien n'a changé, le site répond en
     quelques octets (304), même quand le navigateur a oublié la page. */
  const connue = (copie && copie.headers.get("x-empreinte")) || "";
  const r = await fetch(page.adresse, { cache: connue ? "no-store" : cache, headers: connue ? { "If-None-Match": connue } : {}, credentials: "same-origin", redirect: "manual" });
  signe();
  if (r.type === "opaqueredirect") return { reponse: r };
  if (connue && r.status === 304) return { reponse: copie.clone() };
  if (r.status !== 200) return { erreur: r };
  const empreinte = r.headers.get("etag") || "";
  if (connue && connue === empreinte) {                                    // rien de nouveau : inutile de tout télécharger
    if (r.body) r.body.cancel().catch(() => {});
    return { reponse: copie.clone() };
  }
  const morceaux = []; let taille = 0;
  if (r.body) { const l = r.body.getReader(); for (;;) { const { done, value } = await l.read(); if (done) break; signe(); morceaux.push(value); taille += value.length; } }
  const octets = new Uint8Array(taille); let i = 0;
  for (const m of morceaux) { octets.set(m, i); i += m.length; }
  if (valable(octets, page)) {
    try { await (await caches.open(RESERVE)).put(page.cle, reponse(octets, empreinte)); } catch (e) { /* disque plein : la copie d'avant reste */ }
    return { reponse: reponse(octets) };
  }
  return { reponse: new Response(octets, { status: 200, headers: { "content-type": r.headers.get("content-type") || "text/html; charset=utf-8" } }) };
}

async function servir(evenement, page) {
  let copie = null;
  try { copie = await (await caches.open(RESERVE)).match(page.cle); } catch (e) { copie = null; }
  let signe = () => {}, minuterie = 0, plafond = 0;
  const lassitude = !copie ? new Promise(() => {}) : new Promise((ok) => {
    signe = () => { clearTimeout(minuterie); minuterie = setTimeout(() => ok({ copie: true }), PATIENCE); };
    signe(); plafond = setTimeout(() => ok({ copie: true }), PLAFOND);
  });
  const site = demander(page, copie, () => signe(), "no-cache").catch(() => ({ copie: true }));
  evenement.waitUntil(site);                                               // la nouvelle version finit d'arriver, même si la copie a servi
  const r = await Promise.race([site, lassitude]);
  clearTimeout(minuterie); clearTimeout(plafond); signe = () => {};
  if (r.reponse) return r.reponse;
  if (copie) return copie;
  return r.erreur || pasEncoreGardee(page);
}

function pasEncoreGardee(page) {
  return new Response('<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + "<title>" + page.titre + "</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f2ec;color:#1f2a30;"
    + 'font:16px/1.5 -apple-system,"Segoe UI",Roboto,Arial,sans-serif}main{max-width:440px;margin:24px;padding:28px 26px;background:#fff;border-radius:18px;text-align:center}'
    + "h1{font-size:21px;margin:8px 0}.i{font-size:34px}a{display:inline-block;margin-top:10px;padding:10px 22px;border-radius:999px;background:#2f6fb0;color:#fff;text-decoration:none}</style></head>"
    + '<body><main><div class="i" aria-hidden="true">&#128246;</div><h1>' + page.titre + "</h1><p>Pas de connexion à internet.</p>"
    + "<p>Sur cet ordinateur, ouvrez d’abord ce programme une fois avec internet. Ensuite, il s’ouvrira aussi sans connexion.</p>"
    + '<a href="">Réessayer</a></main></body></html>', { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  /* Chrome et Edge demandent parfois la page de leur côté, pendant que ce fichier se réveille : une nouvelle version serait
     téléchargée deux fois. Cette règle le leur évite ; les autres navigateurs ne la connaissent pas. */
  try { if (e.addRoutes) e.waitUntil(e.addRoutes({ condition: { requestMode: "navigate" }, source: "fetch-event" }).catch(() => {})); } catch (x) { /* sans importance */ }
});
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const nom of await caches.keys()) if (nom.startsWith(FAMILLE) && nom !== RESERVE) await caches.delete(nom);
  await self.clients.claim();
})()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate" || e.request.method !== "GET") return;     // tout le reste passe sans intervention
  const page = pageDe(e.request.url);
  if (page) e.respondWith(servir(e, page));
});
/* La page parle à ce fichier :
   « garder »  : première visite, elle s'est ouverte avant que ce fichier soit en place ; elle demande à être gardée ;
   « oublier » : elle n'a pas pu être déchiffrée (copie abîmée, clé changée) ; « Réessayer » reprendra celle du site. */
self.addEventListener("message", (e) => {
  if ((e.data !== "garder" && e.data !== "oublier") || !e.source || !e.source.url) return;
  const page = pageDe(e.source.url); if (!page) return;
  e.waitUntil((async () => {
    const reserve = await caches.open(RESERVE);
    if (e.data === "oublier") await reserve.delete(page.cle);
    else if (!(await reserve.match(page.cle))) await demander(page, null, () => {}, "default");
  })().catch(() => {}));
});
