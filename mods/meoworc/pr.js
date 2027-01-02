import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, shared, window } from "herdr";
import { C } from "./palette.js";
import { Asking } from "./asking.js";
import { feedBar, feedBlank } from "./feed-bar.js";
import { github, onePull } from "./github.js";
import { filesUrl, PULLS, readPulls } from "./github-model.js";
import { Loaded } from "./loaded.js";
import { ago } from "./model.js";
import { pullAction } from "./requests.js";
import { detail, factLines, link, row, section, splitView, WIDE } from "./split.js";
import { Choice } from "./split-model.js";
import { button, lined, openLink, page, PR_AT, prose, Sized, tag, waitingPart } from "./ui.js";
import { SharedView, sharedFeed } from "./shared-feed.js";
import { Hold } from "./watch.js";

const FILTERS = { review: "To review", mine: "Mine", drafts: "Drafts" };
const NONE = { review: "Nobody waits for your review.", mine: "You have no open pull requests.", drafts: "You have no drafts." };
const TAG = {
  get changes() { return ["Changes requested", C.main]; }, get failing() { return ["Checks fail", C.main]; },
  get conflict() { return ["Conflicts", C.main]; }, get approved() { return ["Approved", C.second]; },
  get waiting() { return ["Waits for review", C.soft]; }, get open() { return ["Open", C.soft]; },
};

const badgeOf = (item) => (item.draft ? ["Draft", C.soft] : TAG[item.state]);

/** One pull request, as a list row: on the page and on the Board's card (the same drawing, `card` adds its line).
 *  Its feed already has `state` and `author` (PULLS, readPulls, the same one the page uses). */
export function pullRow(item, { id = item.key, on = false, now = Date.now(), onClick, card = false } = {}) {
  return row({ id, title: item.title, on, facts: [`${item.repo} #${item.number}`, item.author].filter(Boolean).join(" · "), tags: [badgeOf(item)], age: ago(item.updated, now), onClick, card });
}

export class PullsPage extends Sized {
  constructor(cx) {
    super();
    // Shared with the Board's card, which shows the same list while Jira is off.
    this.feed = new SharedView(cx, sharedFeed("pulls", github(() => PULLS, readPulls)));
    this.details = new Loaded(onePull);
    this.asking = new Asking();
    this.filter = "review";
    this.wantedAt = null;
    this.wanted = null; // a pull request another page asked to open
    this.choices = Object.fromEntries(Object.keys(FILTERS).map((f) => [f, new Choice()]));
    this.hold = new Hold(cx, () => page() === "pr");
    cx.timer.every(300, (cx) => this.look(cx));
  }

  /** Loads the open pull request's details, once somebody sees them. */
  look(cx) {
    const { item, listing } = this.choices[this.filter];
    if (!item || checking() || page() !== "pr" || window()?.visible === false || (listing && (this.size?.width ?? WIDE) < WIDE)) return;
    this.details.want(item, cx);
  }

  row(item, on, now) {
    return pullRow(item, { on, now, onClick: (_e, cx) => { this.choices[this.filter].choose(item); this.look(cx); cx.notify(); } });
  }

  detail(item, now) {
    const { loading, value: more, problem } = this.details.of(item) ?? { loading: true };
    const action = pullAction(item, this.filter), [label, color] = badgeOf(item);
    return detail({ id: `pr-text-${item.key}`, title: item.title,
      body: [
        v_flex().flex_none().gap(8)
          .child(h_flex().flex_wrap().gap(6).items_center().child(tag(label, color)).children((more?.labels ?? []).map((l) => tag(l, C.soft))))
          .child(link(`${item.key}-url`, item.url)),
        factLines([["Author", more?.author || item.author], ["Assignees", more?.assignees.join(", ")], ["Branch", more?.branch && `${more.branch} → ${more.base}`], ["Changes", `+${item.added} -${item.removed}`]]),
        ...(problem ? [h_flex().flex_none().gap(10).items_center().px(14).py(10).rounded(14).bg(C.main).text_color(C.mainInk).child(div().flex_1().min_w(0).child(problem))
          .child(button("pr-again", "Try again", { onClick: (_e, cx) => this.details.again(item, cx) }))] : []),
        ...(more ? [
          section("Description", more.body.trim() ? prose(`${item.key}-text`, more.body, 20_000) : div().text_color(C.label).child("It has no description.")),
          section(more.commits.length === 1 ? "1 commit" : `${more.commits.length + more.more} commits`, ...lined(more.commits.map((c) => h_flex().py(2).gap(10).items_start().text_size(12.5)
            .child(div().w(62).flex_none().text_color(C.label).child(c.id)).child(div().flex_1().min_w(0).child(c.title))
            .child(div().flex_none().text_color(C.label).child([c.who, ago(c.at, now)].filter(Boolean).join(" · "))))),
            ...(more.more ? [div().text_size(12.5).text_color(C.label).child(`${more.more} older on GitHub`)] : [])),
        ] : loading ? [waitingPart()] : []),
      ],
      foot: [h_flex().flex_none().flex_wrap().gap(8)
        .child(button("pr-review", "Review", { strong: true, onClick: (_e, cx) => openLink(filesUrl(item), cx) }))
        .child(this.asking.button("pr-ask", action.label, item, (_e, cx) => cx.spawn(async (cx) => { await this.asking.send(cx, action.kind, item); }), false))],
    });
  }

  /** Another page asked for one pull request: show it, in the filter it is listed in. */
  sent() {
    const want = shared(PR_AT);
    if (want && want.at !== this.wantedAt) {
      this.wantedAt = want.at;
      this.wanted = Date.now() - want.at < 15_000 ? want.key : null;
    }
    if (!this.wanted) return;
    for (const filter of Object.keys(FILTERS)) {
      const item = (this.feed.state.lists?.[filter]?.items ?? []).find((i) => i.key === this.wanted);
      if (!item) continue;
      this.filter = filter;
      this.choices[filter].choose(item);
      this.wanted = null;
      return;
    }
    // Not in any list after all (closed, or past the first page): stop looking once every list has loaded.
    if (!this.feed.state.loading && Object.keys(FILTERS).every((f) => this.feed.state.lists?.[f])) this.wanted = null;
  }

  render(_cx) {
    this.sent();
    const { state } = this.feed, items = state.lists?.[this.filter]?.items ?? [], now = Date.now(), choice = this.choices[this.filter];
    choice.items(items);
    return this.measure(v_flex().size_full().min_h(0).gap(12).text_color(C.charcoal).track_focus(this.hold.handle))
      .child(feedBar({ feed: this.feed, filters: FILTERS, chosen: this.filter, choose: (key, cx) => { this.filter = key; cx.notify(); } }))
      .when(this.asking.speaks(), (el) => el.child(this.asking.banner()))
      .child(!items.length && !choice.item ? feedBlank(state, this.filter, NONE[this.filter])
        : splitView({ id: "pr", choice, width: this.size?.width, items, row: (i, on) => this.row(i, on, now), open: (i) => this.detail(i, now) }));
  }
}
