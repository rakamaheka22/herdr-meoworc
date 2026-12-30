import { View, div } from "gpui-kit";

/** Holds the pictures of the browser preview and draws nothing. Herdr shows a changed picture only from a mod's folder,
 *  and one in Modern Bento's own folder would reload Modern Bento each time. */
export default class PreviewScreen extends View {
  render() { return div(); }
}
