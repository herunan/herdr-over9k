import { View, div } from "gpui-kit";

// Holds the pictures the Chat view shows (over9k-chat): image() only reads files
// under Herdr's home, and a write inside the Chat's own folder would reload it.
// chat.py writes them here and keeps the newest 400. It shows nothing.
export default class ChatMedia extends View {
  render() {
    return div();
  }
}
