import { Bot, Users } from "lucide-react";
import type { Profile, Room } from "./model";
import { useText } from "./text";
export function ChatIntro({
  title,
  primary,
  room,
  team,
  task,
}: {
  title: string;
  primary: Profile;
  room?: Room;
  team: Profile[];
  task: boolean;
}) {
  const t = useText();
  const responder = team.find((m) => m.id === room?.replyTo);
  return (
    <div className="at-intro">
      {room ? <Users size={28} /> : <Bot size={28} />}
      <h2>{title}</h2>
      <p>
        {room
          ? responder
            ? t("defaultResponder").replace("{name}", () => responder.name)
            : t(room.replyTo === "all" ? "all" : "mentions")
          : primary.role}
      </p>
      {(room || task) && (
        <small>
          {(room ? team : [primary])
            .map((p) => p.name + " · " + (p.machine?.name ?? t("local")))
            .join(" / ")}
        </small>
      )}
    </div>
  );
}
