import { AppDialog } from "../../components/AppDialog";
import { RosterForm } from "./Members";
import type { Book, Room } from "./model";
import { useBook } from "./store";
import { useText } from "./text";

export function RoomDialog({
  book,
  room,
  close,
  removed,
}: {
  book: Book;
  room: Room;
  close: () => void;
  removed: () => void;
}) {
  const t = useText();
  const { busy } = useBook();
  return (
    <AppDialog
      title={t("groupMembers") + " · " + room.name}
      onClose={close}
      busy={busy}
    >
      <fieldset disabled={busy} className="at-root rounded-lg p-3">
        <RosterForm
          dialog
          book={book}
          room={room}
          team={false}
          back={close}
          open={close}
          removed={removed}
        />
      </fieldset>
    </AppDialog>
  );
}
