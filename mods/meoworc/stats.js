import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { C, isDark, seriesOn } from "./palette.js";
import { arrivals } from "./arrivals.js";
import { agentDot, countBars, pillBar, stripedBars } from "./charts.js";
import { feedAge, feedBlank } from "./feed-bar.js";
import { crewRows, openWorker } from "./crew.js";
import { harness } from "./harness.js";
import { amount, barHeights, dayLabel, dayTip, money, moment, priceText, repoWords, skillWords, summary, tokens, workerWords } from "./stats-model.js";
import { cardHeader, clock, empty, filterPill, page, Sized, lined } from "./ui.js";
import { liveAgents, usageFeed } from "./usage.js";
import { Hold } from "./watch.js";
import { services } from "./services.js";

const RANGES = [["today", "Today"], ["7", "7 days"], ["30", "30 days"]];
const WIDE = 820, BARS = 150; // px
const ESTIMATE = "Worked out from public API prices. A subscription is billed differently. It can be a little low, as agents do not record every small call.";

const card = (id, { dark } = {}) => v_flex().id(id).min_w(0).p(14).gap(12).rounded(22).bg(dark ? C.chrome : C.surface).text_color(dark ? C.onChrome : C.ink);
const small = (text, color = C.label) => div().min_w(0).text_size(12).text_color(color).child(text);

export class StatsPage extends Sized {
  constructor(cx) {
    super();
    this.range = "today";
    this.feed = usageFeed(cx, { wanted: () => page() === "stats" });
    this.hold = new Hold(cx, () => page() === "stats");
    cx.timer.every(60_000, (cx) => { if (page() === "stats") cx.notify(); }); // resets pass, days end
  }

  costs(s, now) {
    const { total, days } = s, n = days.length, spent = days.reduce((sum, d) => sum + d.dollars, 0);
    const about = this.range === "today" ? ["today", spent > 0 && `${money(spent)}${days.some((d) => d.estimated.length) ? " est." : ""} in the last 7 days`] : [`last ${n} days`, total.dollars > 0 && `${money(total.dollars / n)} a day`];
    return card("costs", { dark: true }).child(h_flex().items_center().gap(10).child(div().flex_1().min_w(0).child(cardHeader("Cost per day", "stats", { dark: true })))
      .children(s.agents.filter((a) => days.some((d) => d.byAgent[a.agent] > 0)).map((a) => h_flex().flex_none().gap(6).items_center().child(agentDot(a.agent)).child(small(a.name, C.muted)))))
      .child(h_flex().px(6).gap(8).items_end().child(div().id("total").flex_none().text_size(38).line_height(1).font_medium().when(total.estimated, (el) => el.tooltip(ESTIMATE)).child(total.text))
        .child(div().flex_1().min_w(0).pb(3).text_size(13).text_color(C.muted).child([total.estimated && "est.", ...about, total.leftOut && `+ ${total.leftOut}`].filter(Boolean).join(" · "))))
      .child(div().px(6).child(stripedBars({ bars: barHeights(days, BARS), height: BARS, solid: n - 1, labels: days.map((d, i) => ({ below: n > 7 && (n - 1 - i) % 5 ? "" : dayLabel(d.day, n), tip: dayTip(d, s.agents) })) })));
  }

  limits(s, now) {
    return card("limits").child(cardHeader("Usage limits", "bolt"))
      .children(s.limits.map((l, i) => {
        const reset = l.over ? "reset since" : l.resets ? `resets ${moment(l.resets, now)}` : "";
        return v_flex().id(`limit-${i}`).px(6).gap(6).accessibility_label(`${l.name}, ${l.label}: ${l.percent}% used`)
          .child(h_flex().gap(8).items_end().child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().child(`${l.name} · ${l.label}`)).child(div().flex_none().text_size(13).font_semibold().child(`${l.percent}%`)))
          .child(pillBar(l.percent / 100, l.percent >= 80 ? C.charcoal : C.second))
          .child(small([reset, `as of ${moment(l.at, now)}`].filter(Boolean).join(" · ")));
      }))
      .child(div().px(6).child(small(s.limits.length ? "What each agent saved last. It is only as new as that." : "No agent has saved a limit here. Claude Code and Codex do when you are signed in with a plan.")));
  }

  /** Two cards: plans that came and were finished, and what reached the Inbox. */
  work(s) {
    const { tasks } = s, n = tasks.length, sum = (key) => (this.range === "today" ? tasks.slice(-1) : tasks).reduce((all, t) => all + t[key], 0);
    const labels = (tip) => tasks.map((t, i) => ({ below: n > 7 && (n - 1 - i) % 5 ? "" : dayLabel(t.day, n), tip: `${dayLabel(t.day)} · ${tip(t)}` }));
    const plan = seriesOn(C.second, C.surface), done = seriesOn(C.charcoal, C.surface);
    const key = (color, text) => h_flex().flex_none().gap(6).items_center().child(div().size(9).flex_none().rounded_full().bg(color)).child(small(text));
    const chart = (id, title, glyph, legend, series, tip, none) => card(id).flex_1().child(h_flex().gap(10).items_center().child(div().flex_1().min_w(0).child(cardHeader(title, glyph))).children(legend))
      .child(tasks.some((t) => series.some(([, k]) => t[k] > 0)) ? div().px(6).child(countBars({ id, height: 90, labels: labels(tip), series: series.map(([color, k]) => ({ color, values: tasks.map((t) => t[k]) })) })) : div().px(6).child(small(none)));
    const svc = services();
    const named = [...(svc.slack !== false ? ["Slack mentions"] : []), ...(svc.jira !== false ? ["Jira news"] : [])];
    const counted = named.length ? `cards, ${named.join(" and ")}` : "cards"; // names only the services that are on
    return [
      chart("tasks", "To do and done per day", "check", [key(plan, `${sum("plans")} to do`), key(done, `${sum("done")} done`)], [[plan, "plans"], [done, "done"]], (t) => `${t.plans} to do, ${t.done} done`,
        "Counts plans that reach your Inbox, and those whose workers report that they are finished."),
      chart("items", "Inbox per day", "inbox", [key(plan, `${sum("items")} ${sum("items") === 1 ? "item" : "items"}`)], [[plan, "items"]], (t) => `${t.items} ${t.items === 1 ? "item" : "items"}`,
        `Counts ${counted} on the day they reach your Inbox.`),
    ];
  }

  agent(a) {
    // Light pages keep 1.1.1's dark circle; dark pages give it the bars' raised dark surface, so the dot keeps
    // the chart's exact colour in both.
    const ring = isDark() ? C.soft : C.charcoal;
    const box = card(`agent-${a.agent}`).flex_1().child(h_flex().gap(10).items_center()
      .child(h_flex().size(32).flex_none().items_center().justify_center().rounded_full().bg(ring).child(agentDot(a.agent)))
      .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().child(a.name)));
    if (a.state !== "ok" && !a.kept) return box.child(div().px(6).child(small(a.state === "none" ? "No usage records on this computer." : "Its records could not be read.")));
    const [price, est] = amount(a).split(/ (?=est\.$)/), notes = [
      a.state === "none" && "Its records are gone. These are the saved numbers.",
      a.state === "unreadable" && "Its records could not be read now. These are the numbers from before.",
      a.unpriced.length && `No price for ${a.unpriced.length === 1 ? a.unpriced[0] : `${a.unpriced.length} models`}`,
      a.zero.length && `Recorded as $0: ${a.zero.length === 1 ? a.zero[0] : `${a.zero.length} models`}`].filter(Boolean);
    return box.child(h_flex().px(6).gap(6).items_end().child(div().text_size(30).line_height(1).font_medium().child(price)).child(div().id(`est-${a.agent}`).pb(2).text_size(12.5).text_color(C.label).when(Boolean(est), (el) => el.tooltip(ESTIMATE)).child(est ?? "")))
      .child(v_flex().px(6).gap(2).child(div().text_size(13).child(`${tokens(a.fresh)} new tokens`)).child(small(`${tokens(a.cached)} cached`)))
      .when(notes.length > 0, (el) => el.child(v_flex().id(`notes-${a.agent}`).px(6).gap(2).tooltip([...a.unpriced, ...a.zero].join(", ")).children(notes.map((t) => small(t)))));
  }

  /** Five rows, the first with a full bar. `rows`: {name, value, big, words, onClick}. */
  board(id, title, glyph, rows, none) {
    const most = Math.max(1, ...rows.map((r) => r.value));
    return card(id).flex_1().child(cardHeader(title, glyph)).child(v_flex().gap(3).children(lined(rows.map((r, i) =>
      v_flex().id(`${id}-${i}`).px(6).py(5).gap(5).rounded(12).tooltip(r.tip ?? r.name).accessibility_label(`${i + 1}. ${r.name}: ${r.big}, ${r.words}`)
        .when(Boolean(r.onClick), (el) => el.cursor_pointer().hover((s) => s.bg(C.soft)).on_click(r.onClick ?? (() => {})))
        .child(h_flex().gap(8).items_center().child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().child(r.name)).child(div().flex_none().text_size(13).font_semibold().child(r.big)))
        .child(div().h(4).w_full().rounded_full().bg(C.soft).child(div().h(4).min_w(4).w(`${Math.round((r.value / most) * 100)}%`).rounded_full().bg(seriesOn(i === 0 ? C.charcoal : C.second, C.soft))))
        .child(div().truncate().text_size(11.5).text_color(C.label).child(r.words))))))
      .when(!rows.length, (el) => el.child(div().px(6).child(small(none))));
  }

  leaders(s) {
    const open = (address) => { const row = crewRows().find((r) => r.address === address); if (row) openWorker(row); };
    return [
      this.board("workers-top", "Agents and workers", "agents", s.workers.map((w) => ({ name: w.name, value: w.fresh, big: tokens(w.fresh), words: `${skillWords(w)} · ${tokens(w.cached)} cached · ${priceText(w)}`, tip: `${w.name}\n${workerWords(w)}`, onClick: w.address && (() => open(w.address)) })), "Sessions show up here by the new tokens they used."),
      this.board("repos-top", "Repos this week", "branch", s.repos.map((r) => ({ name: r.name, value: r.replies, big: String(r.replies), words: repoWords(r), tip: r.path })), "Folders show up here by the replies agents gave in them."),
      this.board("skills-top", "Skills", "bolt", s.skills.map((k) => ({ name: k.name, value: k.count, big: String(k.count), words: skillWords(k) })), "Skills show up here once an agent loads one."),
    ];
  }

  /** Worked out again only when something changed: hovering draws the page many times. */
  numbers(now) {
    const { lists } = this.feed.state, live = liveAgents(), at = harness()?.folder ?? null, came = arrivals();
    const key = JSON.stringify([this.range, Math.floor(now / 60_000), at, live, came]);
    if (this.of !== lists.usage || this.key !== key) {
      this.of = lists.usage;
      this.key = key;
      this.sum = summary(lists.usage.data, lists.usage.models, { range: this.range, now, harness: at, live, arrivals: came });
    }
    return this.sum;
  }

  body(s, now) {
    const wide = (this.size?.width ?? 1200) >= WIDE;
    const side = (big, little) => (wide ? h_flex().flex_none().gap(12).items_stretch().child(big.flex_1()).child(little.w(300).flex_none()) : v_flex().flex_none().gap(12).child(big).child(little));
    const row = (cards) => (wide ? h_flex().flex_none().gap(12).items_stretch() : v_flex().flex_none().gap(12)).children(cards);
    return v_flex().id("stats-body").flex_1().min_h(0).gap(12).overflow_y_scrollbar().mode("hover")
      .child(side(this.costs(s, now), this.limits(s, now)))
      .child(row(s.agents.map((a) => this.agent(a))))
      .child(row(this.work(s)))
      .child(row(this.leaders(s)));
  }

  render() {
    const { state } = this.feed, now = Date.now(), usage = state.lists?.usage, s = usage ? this.numbers(now) : null;
    const says = [state.problem, ...(s?.notes ?? [])].filter(Boolean);
    return this.measure(v_flex().id("stats").size_full().min_h(0).gap(12).text_color(C.charcoal).track_focus(this.hold.handle))
      .child(h_flex().flex_none().flex_wrap().gap(6).items_center()
        .children(RANGES.map(([key, label]) => filterPill(`range-${key}`, label, null, key === this.range, (_e, cx) => { this.range = key; cx.notify(); })))
        .child(feedAge(state.loading ? "Loading…" : state.asOf?.usage ? `as of ${clock(state.asOf.usage)}` : "", state.loading, (_e, cx) => this.feed.refresh(cx))))
      .children(says.map((text, i) => h_flex().id(`says-${i}`).flex_none().px(16).py(10).rounded(22).bg(i === 0 && state.problem ? C.main : C.card).text_color(i === 0 && state.problem ? C.mainInk : C.charcoal).text_size(13).child(div().min_w(0).child(text))))
      .child(!s ? feedBlank(state, "usage", "") : s.agents.some((a) => a.state !== "none" || a.kept) ? this.body(s, now)
        : empty("No usage records yet", "OpenCode, Codex and Claude Code keep them on this computer once you use one."));
  }
}
