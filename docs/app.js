// ---- Réglages (surchargeables par l'URL : ?env=...&period=...) ----
const params = new URLSearchParams(location.search);
// Sans env dans l'URL, la page ouvre l'environnement le plus actif (voir la fin du fichier).
const ENV = params.get("env");
const PERIOD = params.get("period") || "7d";
// Environnement Sentry = hostname sans ".ks2.fr" (cf src/core/sentry/definition.ts du front).
const HOST = !ENV ? "" : ENV.includes(".") ? ENV : `${ENV}.ks2.fr`;
const SENTRY_WEB = "https://ks2-vn.sentry.io";
// Appel direct de l'API Sentry depuis le navigateur (elle autorise le CORS), région de l'organisation ks2-vn.
const SENTRY_API = "https://de.sentry.io/api/0/organizations/ks2-vn";
// Token personnel de chaque utilisateur, gardé dans son navigateur uniquement.
const TOKEN_KEY = "sentry-dashboard-token";
const getToken = () => localStorage.getItem(TOKEN_KEY);
const SLOW = "3s";
const BASE = `span.op:http.client environment:${ENV}`;
const AGG = [
	"count()",
	"avg(span.duration)",
	"p50(span.duration)",
	"p95(span.duration)",
	"p99(span.duration)",
	"max(span.duration)",
	"sum(span.duration)",
	"failure_rate()",
];
// Chemins à identifiant regroupés : {x} = n'importe quoi (joker * côté Sentry). Ajouter une ligne pour un nouveau groupe.
const GROUPS = [
	"POST /proxy/r/s/ks2/api/v2/workflow/task/{id}/open",
	"POST /proxy/r/s/ks2/api/v2/workflow/processes/{id}",
	"GET /proxy/r/s/ks2/api/v2/node/treenode/node/workspace/SpacesStore/{uuid}",
	"GET /proxy/r/s/ks2/api/v2/node/workspace/SpacesStore/{uuid}",
	"GET /proxy/r/s/ks2/api/v2/node/doclist/all/site/{chemin}",
	"GET /proxy/r/s/ks2/api/v2/workflow/linked/{uuid}",
	"POST /proxy/r/s/ks2/api/workflow/lad/update/{id}",
	"GET /proxy/r/s/ks2/api/workflow/lad/{id}",
	"GET /proxy/nar/s/api/internal/shared/node/{id}/metadata",
	"GET /proxy/r/s/ks2/api/v2/sites/{site}/memberships",
	"POST /api/users/preferences/NAVIGATION_V2.navigation_dashboard.site_widget_{n}",
];

// ---- Regroupement ----
const toPattern = (label) => {
	const [method, p] = label.split(" ");
	return `${method} https://${HOST}${p.replace(/\{[a-z]+\}/g, "*")}`;
};
const GROUP_RX = GROUPS.map((l) => [
	l,
	new RegExp("^" + l.split(/\{[a-z]+\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$"),
]);
const stripHost = (desc) => String(desc || "").replace(/^(\S+) https?:\/\/[^/]+/, "$1 ");
const norm = (desc) => {
	const s = stripHost(desc);
	const g = GROUP_RX.find(([, rx]) => rx.test(s));
	return g ? g[0] : s;
};

// ---- Appels Sentry (via le proxy local) ----
// Pas plus de 4 requêtes simultanées : l'API Sentry limite les appels concurrents.
const pool = (n) => {
	let active = 0;
	const queue = [];
	const next = () => {
		if (active >= n || !queue.length) return;
		active++;
		const [fn, ok, ko] = queue.shift();
		fn().then(ok, ko).finally(() => {
			active--;
			next();
		});
	};
	return (fn) => new Promise((ok, ko) => { queue.push([fn, ok, ko]); next(); });
};
const run = pool(4);
const sentry = (endpoint, args) =>
	run(async () => {
		const u = new URLSearchParams({ dataset: "spans", statsPeriod: PERIOD, project: "-1" });
		for (const [k, v] of Object.entries(args)) {
			u.delete(k);
			[].concat(v).forEach((x) => u.append(k, x));
		}
		const r = await fetch(`${SENTRY_API}/${endpoint}/?${u}`, { headers: { Authorization: `Bearer ${getToken()}` } });
		const body = await r.json().catch(() => null);
		if (r.status === 401 || r.status === 403) throw Object.assign(new Error("Token Sentry refusé : il est invalide, expiré ou n'a pas le scope org:read."), { auth: true });
		const detail = body?.detail ?? (typeof body === "string" ? body : r.statusText);
		// Sentry refuse un token utilisé depuis un site non déclaré (cas d'un token personnel) : seul un token d'intégration interne avec ce site autorisé marche.
		if (String(detail).startsWith("Invalid origin")) throw Object.assign(new Error(`Sentry refuse ce token depuis ${location.origin}. Utilisez le token de l'intégration interne du dashboard, qui autorise ce site (voir le README).`), { auth: true });
		if (!r.ok) throw new Error(`Sentry ${r.status} sur ${endpoint} : ${detail}\nRequête : ${args.query}`);
		return body;
	});
const table = (field, query, extra = {}) => sentry("events", { field, query, ...extra }).then((b) => b.data ?? []);
const agg = (v = {}) => ({
	count: v["count()"] ?? 0,
	avg: v["avg(span.duration)"],
	p50: v["p50(span.duration)"],
	p95: v["p95(span.duration)"],
	p99: v["p99(span.duration)"],
	max: v["max(span.duration)"],
	sum: v["sum(span.duration)"] ?? 0,
	fail: v["failure_rate()"] ?? 0,
});

// ---- Format ----
const nf0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const int = (v) => (v == null || Number.isNaN(v) ? "—" : nf0.format(v));
const d1 = (v) => (v == null || Number.isNaN(v) ? "—" : nf1.format(v));
const when = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const day = (t) => ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."][t.getDay()] + " " + t.getDate();

const h = (tag, props = {}, ...children) => {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(props)) {
		if (k === "style") Object.assign(el.style, v);
		else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
		else el[k] = v;
	}
	el.append(...children.flat().filter((c) => c != null));
	return el;
};
const $ = (id) => document.getElementById(id);
// Libellé d'appel "GET /chemin" : méthode en pastille, chemin en chasse fixe.
const ep = (text) => {
	const m = String(text).match(/^([A-Z]+) (.*)$/);
	// Coupures autorisées après chaque "/" plutôt qu'au milieu d'un mot.
	const path = (p) => h("span", { className: "ep-path" }, p.split("/").flatMap((s, i) => (i ? [h("wbr"), "/" + s] : [s])));
	if (!m) return path(String(text));
	const method = h("span", { className: "ep-method", textContent: m[1] });
	method.dataset.m = m[1];
	return h("span", { className: "ep" }, method, path(m[2]));
};
const SORT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';

// ---- Infobulle ----
const tip = $("tip");
const showTip = (ev, title, text) => {
	tip.replaceChildren(h("b", { textContent: title }), h("span", { textContent: text }));
	tip.hidden = false;
	const x = ev.clientX + 14 + tip.offsetWidth > innerWidth ? ev.clientX - 14 - tip.offsetWidth : ev.clientX + 14;
	tip.style.left = Math.max(0, x) + "px";
	tip.style.top = ev.clientY + 14 + "px";
};
const hideTip = () => { tip.hidden = true; };

// ---- Rendu ----
const renderKpis = (t, slowCount) => {
	const card = (label, value, unit, foot) =>
		h("div", { className: "card" },
			h("div", { className: "kpi-label", textContent: label }),
			h("div", { className: "kpi-value" }, value, unit && h("span", { className: "kpi-unit", textContent: unit })),
			foot && h("div", { className: "kpi-label", textContent: foot }));
	$("kpis").replaceChildren(
		card("Appels mesurés", int(t.count)),
		card("Temps moyen", int(t.avg), "ms"),
		card("Médiane", int(t.p50), "ms"),
		card("p95 (95 % des appels plus rapides)", int(t.p95), "ms"),
		card("Temps d'attente cumulé", d1(t.sum / 3.6e6), "h"),
		card("Appels en échec", d1(t.fail * 100), "%"),
		card(`Appels de plus de ${SLOW.replace("s", " s")}`, int(slowCount), null, `${d1(t.count ? (slowCount / t.count) * 100 : null)} % des appels`),
		card("Appel le plus long", d1(t.max / 1000), "s"),
	);
};

const renderTimeChart = (el, rows, step, field, kind, color, tipText) => {
	const first = rows.findIndex((r) => r.count > 0);
	rows = first < 0 ? [] : rows.slice(first);
	if (!rows.length) { el.replaceChildren(h("p", { className: "sub", textContent: "Aucun appel mesuré sur la période." })); return; }
	const W = Math.max(280, el.clientWidth), H = 220, m = { t: 12, r: 12, b: 28, l: 56 };
	const x = d3.scaleTime().domain([rows[0].t, new Date(+rows[rows.length - 1].t + step)]).range([m.l, W - m.r]);
	const vis = rows.filter((r) => r.count > 0 && r[field] != null);
	const y = d3.scaleLinear().domain([0, d3.max(vis, (r) => r[field]) || 1]).nice().range([H - m.b, m.t]);
	const hourly = step < 86400e3;
	const svg = d3.create("svg").attr("width", W).attr("height", H).style("display", "block");
	svg.append("g").attr("class", "grid").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(W - m.l - m.r)).tickFormat(""));
	svg.append("g").attr("class", "axis").attr("transform", `translate(${m.l},0)`)
		.call(d3.axisLeft(y).ticks(4).tickSize(0).tickPadding(10).tickFormat(int))
		.call((g) => g.select(".domain").remove());
	svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - m.b})`)
		.call(d3.axisBottom(x).ticks(Math.max(2, Math.floor((W - m.l - m.r) / 80))).tickSize(4).tickPadding(6).tickFormat((t) => (t.getHours() === 0 || !hourly ? day(t) : t.getHours() + "h")));
	const bw = Math.max(1, x(new Date(+rows[0].t + step)) - x(rows[0].t));
	let marks = null;
	if (kind === "bar") {
		// Barres arrondies en haut seulement, posées sur la ligne de base.
		const gap = bw > 4 ? 2 : 0, w = Math.max(1, bw - gap), rad = Math.min(3, w / 2);
		marks = svg.append("g").selectAll("path").data(vis).join("path")
			.attr("d", (r) => {
				const x0 = x(r.t) + gap / 2, y0 = y(r[field]), hgt = Math.max(0, y(0) - y0), rr = Math.min(rad, hgt);
				return `M${x0},${y0 + hgt}V${y0 + rr}Q${x0},${y0} ${x0 + rr},${y0}H${x0 + w - rr}Q${x0 + w},${y0} ${x0 + w},${y0 + rr}V${y0 + hgt}Z`;
			})
			.style("fill", color)
			.style("transition", "opacity .12s ease-out");
	} else {
		const defined = (r) => r.count > 0 && r[field] != null;
		const area = d3.area().defined(defined).x((r) => x(r.t) + bw / 2).y0(y(0)).y1((r) => y(r[field]));
		const line = d3.line().defined(defined).x((r) => x(r.t) + bw / 2).y((r) => y(r[field])).curve(d3.curveMonotoneX);
		svg.append("path").datum(rows).attr("d", area.curve(d3.curveMonotoneX)).style("fill", color).style("opacity", 0.08);
		svg.append("path").datum(rows).attr("d", line).style("fill", "none").style("stroke", color).style("stroke-width", 2).style("stroke-linejoin", "round");
	}
	const guide = svg.append("line").attr("y1", m.t).attr("y2", H - m.b).style("stroke", "var(--line-strong)").style("stroke-dasharray", "3 3").style("display", "none");
	const dot = svg.append("circle").attr("r", 4.5).style("fill", color).style("stroke", "var(--panel)").style("stroke-width", 2).style("display", "none");
	svg.append("rect").attr("x", m.l).attr("y", m.t).attr("width", W - m.l - m.r).attr("height", H - m.t - m.b).style("fill", "transparent")
		.on("pointermove", (ev) => {
			const [px] = d3.pointer(ev);
			const i = Math.min(rows.length - 1, Math.max(0, Math.floor((+x.invert(px) - +rows[0].t) / step)));
			const r = rows[i];
			const cx = x(r.t) + bw / 2;
			if (marks) marks.style("opacity", (d) => (d === r ? 1 : 0.45));
			else {
				guide.attr("x1", cx).attr("x2", cx).style("display", null);
				if (r.count > 0 && r[field] != null) dot.attr("cx", cx).attr("cy", y(r[field])).style("display", null);
				else dot.style("display", "none");
			}
			showTip(ev, hourly ? `${day(r.t)}, ${r.t.getHours()}h` : day(r.t), tipText(r));
		})
		.on("pointerleave", () => { guide.style("display", "none"); dot.style("display", "none"); marks?.style("opacity", 1); hideTip(); });
	el.replaceChildren(svg.node());
};

// second (optionnel) : 2e barre sous la première, avec sa propre échelle.
const renderBars = (el, rows, first, second) => {
	if (!rows.length) { el.replaceChildren(h("p", { className: "sub", textContent: "Aucun appel sur la période." })); return; }
	const max1 = d3.max(rows, first.value) || 1;
	const max2 = second ? d3.max(rows, second.value) || 1 : 1;
	const line = (v, m, text, color) =>
		h("div", { className: "bar-line" },
			h("div", { className: "bar-track" }, h("div", { className: "bar", style: { width: Math.max(0.5, (v / m) * 100) + "%", background: color } })),
			h("div", { className: "bar-val", textContent: text }));
	const legend = second ?
		h("div", { className: "legend" },
			[[first.legend, "var(--c0)"], [second.legend, "var(--c1)"]].map(([t, c]) => h("span", {}, h("span", { className: "key", style: { background: c } }), t))) : [];
	el.replaceChildren(
		...[legend].flat(),
		...rows.map((r) =>
			h("div", { onpointermove: (ev) => showTip(ev, r.endpoint, first.tip(r)), onpointerleave: hideTip },
				h("div", { className: "bar-label" }, ep(r.endpoint)),
				line(first.value(r), max1, first.text(r), "var(--c0)"),
				second && line(second.value(r), max2, second.text(r), "var(--c1)"))),
	);
};

// columns : [libellé, cellule affichée, valeur de tri (optionnelle : colonne non triable sans)]. Clic sur un en-tête = tri,
// 2e clic = sens inverse. Les nombres commencent en décroissant, le texte en croissant.
const renderTable = (el, columns, rows) => {
	let sortCol = null, dir = 1;
	const draw = () => {
		const sorted = sortCol == null ? rows : [...rows].sort((a, b) => {
			const va = columns[sortCol][2](a), vb = columns[sortCol][2](b);
			if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1;
			return (typeof va === "string" ? va.localeCompare(vb, "fr") : va - vb) * dir;
		});
		el.replaceChildren(
			h("thead", {}, h("tr", {}, columns.map(([label, , key], i) => {
				if (!key) return h("th", { textContent: label });
				const active = i === sortCol;
				return h("th", { className: "sortable" + (active ? " sorted" : ""), ariaSort: active ? (dir > 0 ? "ascending" : "descending") : "none" },
					h("button", {
						type: "button",
						onclick: () => {
							if (active) dir = -dir;
							else { sortCol = i; dir = typeof key(rows[0] ?? {}) === "string" ? 1 : -1; }
							draw();
						},
					}, label, h("span", { className: "sort-ind", ariaHidden: "true", innerHTML: SORT_ICON })));
			}))),
			h("tbody", {}, sorted.map((r) => h("tr", {}, columns.map(([, cell]) => {
				const v = cell(r);
				return h("td", {}, v instanceof Node ? v : String(v));
			})))),
		);
	};
	draw();
};

// ---- Chargement ----
const load = async () => {
	const days = parseInt(PERIOD, 10) * ({ h: 1 / 24, d: 1, w: 7 }[PERIOD.slice(-1)] ?? 1);
	const interval = days <= 7 ? "1h" : days <= 31 ? "6h" : "1d";
	$("title").textContent = `Appels API du front — ${ENV}`;
	$("scope").textContent = `${ENV} · appels HTTP mesurés par Sentry dans le navigateur · période ${PERIOD} · appels avec identifiant regroupés`;

	const slowQuery = `${BASE} span.duration:>${SLOW}`;
	const [totalsRows, top, groups, slowBy, slowest, ts] = await Promise.all([
		table(AGG, BASE, { per_page: 1 }),
		table(["span.description", ...AGG], `${BASE} !span.description:[${GROUPS.map((g) => JSON.stringify(toPattern(g))).join(",")}]`, { sort: "-sum(span.duration)", per_page: 50 }),
		Promise.all(GROUPS.map((g) => table(AGG, `${BASE} span.description:${JSON.stringify(toPattern(g))}`, { per_page: 1 }))),
		table(["span.description", "count()", "max(span.duration)"], slowQuery, { sort: "-count()", per_page: 100 }),
		table(["span.description", "span.duration", "timestamp", "trace"], slowQuery, { sort: "-span.duration", per_page: 30 }),
		sentry("events-timeseries", { yAxis: ["count()", "p95(span.duration)"], interval, query: BASE }),
	]);

	const totals = agg(totalsRows[0]);

	// Appels > 3 s et max, par chemin regroupé
	const slowByEndpoint = {};
	slowBy.forEach((v) => {
		const k = norm(v["span.description"]);
		const g = (slowByEndpoint[k] ??= { n: 0, max: 0 });
		g.n += v["count()"] ?? 0;
		g.max = Math.max(g.max, v["max(span.duration)"] ?? 0);
	});
	const slowCount = Object.values(slowByEndpoint).reduce((s, g) => s + g.n, 0);

	// Tableau complet : groupes + top 50 hors groupes
	const row = (endpoint, a) => ({
		endpoint, ...a,
		total_min: a.sum / 60000,
		share: totals.sum ? (a.sum / totals.sum) * 100 : null,
		slow: slowByEndpoint[endpoint]?.n ?? 0,
	});
	const endpoints = [
		...groups.map((rows, i) => row(GROUPS[i], agg(rows[0]))),
		...top.map((v) => row(norm(v["span.description"]), agg(v))),
	].filter((r) => r.count > 0).sort((a, b) => b.sum - a.sum);
	const byEndpoint = Object.fromEntries(endpoints.map((r) => [r.endpoint, r]));

	renderKpis(totals, slowCount);
	if (endpoints[0])
		$("lede").replaceChildren(
			"Sur la période, l'appel qui pèse le plus est ", ep(endpoints[0].endpoint),
			", avec ", h("strong", { textContent: `${d1(endpoints[0].share)} %` }), " du temps d'attente cumulé.");
	else $("lede").textContent = "Aucun appel mesuré sur la période.";

	// Séries temporelles
	const series = (y) => ts.timeSeries?.find((s) => s.yAxis === y);
	const cs = series("count()"), ps = series("p95(span.duration)");
	// Pas des buckets déduit des timestamps (ms) : meta.interval n'a pas d'unité fiable.
	const step = cs?.values?.length > 1 ? cs.values[1].timestamp - cs.values[0].timestamp : 3600e3;
	const points = (cs?.values ?? [])
		.map((b, i) => ({ t: new Date(b.timestamp), count: b.value ?? 0, p95: ps?.values?.[i]?.value ?? null, out: b.incompleteReason === "EXCEEDS_QUERY_RANGE" }))
		.filter((p) => !p.out);
	renderTimeChart($("vol"), points, step, "count", "bar", "var(--c0)", (r) => `${int(r.count)} appels`);
	renderTimeChart($("p95"), points, step, "p95", "line", "var(--c0)", (r) => (r.count > 0 && r.p95 != null ? `p95 ${int(r.p95)} ms · ${int(r.count)} appels` : "Aucun appel"));

	renderBars($("top-bars"), endpoints.slice(0, 12), {
		value: (r) => r.total_min,
		text: (r) => `${d1(r.total_min)} min`,
		tip: (r) => `${int(r.count)} appels · moyenne ${int(r.avg)} ms · p95 ${int(r.p95)} ms · max ${int(r.max)} ms · ${d1(r.share)} % du cumul`,
	});

	const slowRows = Object.entries(slowByEndpoint)
		.map(([endpoint, g]) => ({ endpoint, slow: g.n, max_s: g.max / 1000, e: byEndpoint[endpoint] }))
		.sort((a, b) => b.slow - a.slow || b.max_s - a.max_s);
	renderBars($("slow-bars"), slowRows, {
		value: (r) => r.slow,
		text: (r) => `${int(r.slow)} > 3 s`,
		legend: "Appels de plus de 3 s",
		tip: (r) => (r.e
			? `${int(r.slow)} sur ${int(r.e.count)} appels (${d1((r.slow / r.e.count) * 100)} %) · médiane ${int(r.e.p50)} ms · max ${d1(r.max_s)} s`
			: `${int(r.slow)} appels de plus de 3 s · max ${d1(r.max_s)} s`),
	}, {
		value: (r) => r.max_s,
		text: (r) => `max ${d1(r.max_s)} s`,
		legend: "Appel le plus long",
	});

	renderTable($("slowest"), [
		["Appel", (v) => ep(stripHost(v["span.description"])), (v) => stripHost(v["span.description"])],
		["Durée (s)", (v) => d1(v["span.duration"] / 1000), (v) => v["span.duration"]],
		["Date", (v) => (v.timestamp ? when.format(new Date(v.timestamp)) : "—"), (v) => (v.timestamp ? Date.parse(v.timestamp) : null)],
		["Trace", (v) => (v.trace ? h("a", { href: `${SENTRY_WEB}/explore/traces/trace/${v.trace}`, target: "_blank", rel: "noopener", textContent: "Voir la trace" }) : "—")],
	], slowest);

	renderTable($("all"), [
		["Appel", (r) => ep(r.endpoint), (r) => r.endpoint],
		["Nb d'appels", (r) => int(r.count), (r) => r.count],
		["Moyenne (ms)", (r) => int(r.avg), (r) => r.avg],
		["Médiane (ms)", (r) => int(r.p50), (r) => r.p50],
		["p95 (ms)", (r) => int(r.p95), (r) => r.p95],
		["p99 (ms)", (r) => int(r.p99), (r) => r.p99],
		["Max (ms)", (r) => int(r.max), (r) => r.max],
		["> 3 s", (r) => int(r.slow), (r) => r.slow],
		["Cumul (min)", (r) => d1(r.total_min), (r) => r.total_min],
		["% du cumul", (r) => d1(r.share), (r) => r.share],
		["Échecs (%)", (r) => d1(r.fail * 100), (r) => r.fail],
	], endpoints);
};

// ---- Filtres : changer une liste recharge la page avec les nouveaux paramètres d'URL ----
const PERIODS = [["24h", "24 heures"], ["7d", "7 jours"], ["14d", "14 jours"], ["30d", "30 jours"], ["90d", "90 jours"]];
const fillSelect = (el, options, value) => {
	if (!options.some(([v]) => v === value)) options = [[value, value], ...options];
	el.replaceChildren(...options.map(([v, label]) => h("option", { value: v, textContent: label, selected: v === value })));
};
const onFilter = (el, key) =>
	el.addEventListener("change", () => {
		params.set(key, el.value);
		location.search = params.toString();
	});
fillSelect($("period-select"), PERIODS, PERIOD);
if (ENV) fillSelect($("env-select"), [[ENV, ENV]], ENV);
onFilter($("period-select"), "period");
onFilter($("env-select"), "env");

// ---- Token : demandé une fois, puis gardé dans le navigateur ----
const askToken = (message) => {
	$("token-form").hidden = false;
	$("token-msg").textContent = message ?? "";
	$("token-msg").hidden = !message;
	$("lede").textContent = "Renseignez votre token Sentry pour afficher les données.";
	$("token-input").focus();
};
$("token-form").addEventListener("submit", (ev) => {
	ev.preventDefault();
	const v = $("token-input").value.trim();
	if (!v) return;
	localStorage.setItem(TOKEN_KEY, v);
	location.reload();
});
$("token-change").addEventListener("click", () => askToken());

const fail = (e) => {
	if (e.auth) {
		askToken(e.message);
		return;
	}
	$("error").textContent = e.message;
	$("error").hidden = false;
	$("lede").textContent = "Le chargement a échoué.";
};

if (!getToken()) askToken();
else {
	// Environnements qui ont des appels HTTP mesurés sur 30 jours, du plus actif au moins actif.
	const envs = table(["environment", "count()"], "span.op:http.client has:environment", { sort: "-count()", per_page: 100, statsPeriod: "30d" });
	if (!ENV) {
		// Pas d'environnement dans l'URL : on ouvre le plus actif.
		envs.then((rows) => {
			if (!rows.length) throw new Error("Aucun environnement n'a d'appels mesurés par Sentry sur les 30 derniers jours.");
			params.set("env", rows[0].environment);
			location.replace("?" + params);
		}).catch(fail);
	} else {
		envs.then((rows) => fillSelect($("env-select"), rows.map((r) => [r.environment, `${r.environment} (${int(r["count()"])} appels sur 30 j)`]), ENV))
			.catch(() => {});
		load().catch(fail);
	}
}
