import { div } from "gpui-kit";
import { shared, setShared } from "herdr";
import { h_flex, v_flex } from "gpui-base";
import { C } from "./palette.js";
import { Asking } from "./asking.js";
import { feedBar, feedBlank } from "./feed-bar.js";
import { Feed } from "./feed.js";
import { github } from "./github.js";
import { issues, readIssues } from "./github-model.js";
import { Investigate } from "./investigate.js";
import { tickets } from "./jira.js";
import { ago } from "./model.js";
import { detail, row, splitView, turn } from "./split.js";
import { Choice } from "./split-model.js";
import { button, openLink, page, prose, Sized, tag, TextBox } from "./ui.js";
import { LEAD } from "./names.js";
import { Hold } from "./watch.js";
import { services } from "./services.js";
import { shownFor, sourceWhenOff } from "./setup-model.js";

const FILTERS = { assigned: "Assigned", created: "Created by me", quiet: "Quiet 30 days" };
const SOURCE = "meoworc.issues"; // which of the two was shown last
const NONE = { assigned: "No open issue is assigned to you.", created: "You have created no open issues.", quiet: "No issue has been quiet for 30 days." };
const ref = (item) => (item.repo ? `${item.repo} #${item.number}` : item.key);

export class IssuesPage extends Sized {
  constructor(cx) {
    super();
    // Each source keeps its own place, and loads when it is first shown.
    const source = (name, label, load) => ({ name, label, feed: new Feed(cx, load, () => this.source === name, () => name !== "jira" || services().jira !== false),
      filter: "assigned", choice: new Choice(),
    });
    this.sources = { github: source("github", "GitHub", github(issues, readIssues)), jira: source("jira", "Jira", tickets) };
    this.source = sourceWhenOff(shared(SOURCE) === "jira" ? "jira" : "github", shownFor({ ...services() }).sources);
    cx.timer.every(500, (cx) => this.syncSource(cx));
    this.asking = new Asking();
    this.box = new TextBox(`Tell ${LEAD} what to do with this issue`, (cx) => this.send(cx));
    this.rca = new Investigate(this.asking, () => this.box.value, (item, notice, words) => {
      if (notice) this.asking.notice = notice;
      if (notice && this.at.choice.item?.key === item.key && this.box.value === words) this.box.value = this.at.choice.text = "";
    });
    this.hold = new Hold(cx, () => page() === "issue", [this.box, this.rca.space]);
  }

  get at() { return this.sources[this.source]; }

  /** Jira off: GitHub shows without the switch; the saved choice stays for when Jira is back on (outside render).
   *  Goes through turn(), so words typed for an item stay with that item and never move to the other source. */
  syncSource(cx) {
    const want = sourceWhenOff(shared(SOURCE) === "jira" ? "jira" : "github", shownFor({ ...services() }).sources);
    if (want === this.source) return;
    this.turn(() => { this.source = want; });
    this.at.feed.look(cx);
    cx.notify();
  }

  turn(change) { turn(this.box, () => this.at.choice, change); }

  choose(item, cx) {
    this.turn(() => this.at.choice.choose(item));
    cx.notify();
  }

  show(name, cx) {
    if (name === this.source) return;
    this.turn(() => { this.source = name; });
    setShared(SOURCE, name);
    this.at.feed.look(cx); // the first show loads at once; a later one keeps the five minutes
    cx.notify();
  }

  send(cx) {
    const { choice } = this.at, { item } = choice, words = this.box.value, kind = this.source === "jira" ? "ticket" : "issue";
    if (!item) return;
    choice.text = words;
    cx.spawn(async (cx) => {
      if (!(await this.asking.send(cx, kind, item, words))) return;
      const here = choice === this.at.choice && choice.item?.key === item.key;
      if (here) choice.text = this.box.value; // words typed since stay
      choice.sent(item.key, words);
      if (here) this.box.value = choice.text;
    });
  }

  row(item, on, now) {
    return row({ id: item.key, title: item.title, on, facts: ref(item), tags: item.status ? [[item.status, C.soft]] : [], age: ago(item.updated, now), onClick: (_e, cx) => this.choose(item, cx) });
  }

  detail(item) {
    const jira = this.source === "jira";
    const said = jira ? [item.type, item.priority, item.status] : [item.comments === 1 ? "1 comment" : `${item.comments} comments`];
    return detail({ id: "issue-text", title: item.title,
      body: [
        h_flex().flex_none().flex_wrap().gap(6).items_center().child(div().text_size(12).text_color(C.label).child([ref(item), ...said].filter(Boolean).join(" · "))).children((item.labels ?? []).map((l) => tag(l, C.soft))),
        item.body.trim() ? prose(`${item.key}-text`, item.body, 20_000, { jira }) : div().text_color(C.label).child(jira ? "This ticket has no text." : "This issue has no text."),
      ],
      foot: [...this.rca.choice(item), this.box.draw().flex_none(), h_flex().flex_none().flex_wrap().gap(8)
        .child(this.asking.button("issue-ask", jira ? "Do this ticket" : "Do this one", item, (_e, cx) => this.send(cx)))
        .child(this.rca.button(item, "issue-rca"))
        .child(button("issue-open", jira ? "Open in Jira" : "Open on GitHub", { onClick: (_e, cx) => openLink(item.url, cx) }))],
    });
  }

  render(_cx) {
    for (const b of [this.box, this.rca.space]) b.typing.begin();
    const view = shownFor({ ...services() }); // Jira off: GitHub shows, without the switch
    const at = this.at, { state } = at.feed, items = state.lists?.[at.filter]?.items ?? [], now = Date.now();
    // An issue of another filter stays open, with its newest text.
    const { choice } = at, open = choice.item && Object.values(state.lists ?? {}).flatMap((l) => l.items).find((i) => i.key === choice.item.key);
    choice.items(items);
    if (choice.gone && open) choice.item = open;
    const both = h_flex().p(3).mr(6).gap(2).rounded_full().bg(C.card).children(Object.values(this.sources).map((s) => {
      const on = s === at;
      return h_flex().id(`source-${s.name}`).h(28).px(12).items_center().rounded_full().bg(on ? C.main : C.card).text_color(on ? C.mainInk : C.charcoal).text_size(13).font_medium()
        .cursor_pointer().accessibility_label(s.label).on_click((_e, cx) => this.show(s.name, cx)).child(s.label);
    }));
    return this.measure(v_flex().size_full().min_h(0).gap(12).text_color(C.charcoal).track_focus(this.hold.handle))
      .child(feedBar({ feed: at.feed, filters: FILTERS, chosen: at.filter, before: view.sources.length > 1 ? both : null, choose: (key, cx) => { at.filter = key; cx.notify(); } }))
      .when(this.asking.speaks(), (el) => el.child(this.asking.banner()))
      .child(!items.length && !choice.item ? feedBlank(state, at.filter, NONE[at.filter])
        : splitView({ id: "issue", choice, width: this.size?.width, items, row: (i, on) => this.row(i, on, now), open: (i) => this.detail(i) }));
  }
}
