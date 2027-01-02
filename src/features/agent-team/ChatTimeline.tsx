import { NativeTurn } from "./NativeTurn";
import { useRef } from "react";
import { TerminalSquare } from "lucide-react";
import { ReplyActions, type ReplyLinks } from "./ReplyActions";
import { ChatAnswer } from "./ChatAnswer";
import { DeliveryCard } from "./DeliveryCard";
import { TurnStatus } from "./TurnStatus";
import { type Delivery, type Profile, type Room } from "./model";
import type { SessionSnapshot, TimelineRow } from "./sessionTimeline";
import { useText } from "./text";

export function ChatTimeline({
  rows,
  task,
  pending,
  nativeBusy,
  onClosed,
  onUsage,
  fork,
  recompose,
  terminal,
  room,
  team,
  snapshot,
  delivery,
  view,
  handoff,
  quote,
  replies,
  assign,
}: {
  rows: TimelineRow[];
  task: boolean;
  pending: boolean;
  nativeBusy: (id: string, value: boolean) => void;
  fork?: (question: string, answer: string) => void;
  onUsage?: (report: import("./ContextMeter").UsageReport) => void;
  onClosed?: (id: string) => void;
  recompose?: (text: string) => void;
  terminal: boolean;
  room?: Room;
  team: Profile[];
  snapshot?: SessionSnapshot;
  delivery?: Delivery;
  view: (id: string) => void;
  handoff: (from: string, to: string, text: string) => void;
  quote: (text: string, member?: string) => void;
  replies?: Map<string, string>;
  assign?: (body: string) => void;
}) {
  const t = useText();
  const last = new Map<string, string>();
  for (const { message } of rows)
    for (const d of message.deliveries) last.set(d.member, d.id);
  const latestTurn = snapshot?.turns?.at(-1);
  const prompt = useRef(new Map<string, HTMLDivElement>());
  return (
    <>
      {rows.map(({ message: m, turn, terminal: tui }) => {
        const links: ReplyLinks = {
          top: () =>
            prompt.current.get(m.id)?.scrollIntoView({ block: "start" }),
          fork: fork ? (answer) => fork(m.body, answer) : undefined,
        };
        const imageLabel = m.imageCount
          ? t("imageMessage").replace("{count}", String(m.imageCount))
          : undefined;
        const active =
          !!turn && turn === latestTurn && snapshot?.live && !terminal;
        const status =
          active && turn.status === "working"
            ? (snapshot?.status ?? turn.status)
            : turn?.status;
        return (
          <article key={m.id} className="at-stack">
            <div
              ref={(el) => {
                if (el) prompt.current.set(m.id, el);
                else prompt.current.delete(m.id);
              }}
              title={new Date(m.at).toLocaleString()}
              className={m.terminalOnly ? "at-event" : "at-mine"}
            >
              {task && <small>{new Date(m.at).toLocaleString()}</small>}
              {tui && (
                <small className="at-line">
                  <TerminalSquare size={12} />
                  TUI
                </small>
              )}
              {imageLabel && imageLabel !== m.body && (
                <small>{imageLabel}</small>
              )}
              <p className="at-text">{m.body}</p>
            </div>
            {!m.deliveries.length && !tui && <small>{t("noteOnly")}</small>}
            {tui && turn && delivery && (
              <div className="at-stack at-chat-result">
                <TurnStatus
                  row={delivery}
                  sentAt={m.at}
                  result={{
                    output: turn.answer,
                    status: status ?? null,
                    structured: true,
                    receivedAt: turn.finishedAt ?? undefined,
                  }}
                  live={!!active}
                  watching={!!active}
                  paused={false}
                  sending={false}
                  terminal={() => view(delivery.member)}
                  progress={turn.progress}
                />
                {turn.answer && <ChatAnswer text={turn.answer} />}
                <div className="at-line at-turn-actions">
                  {turn.answer && (
                    <ReplyActions
                      answer={turn.answer}
                      quote={quote}
                      links={links}
                      at={turn.finishedAt ?? m.at}
                    />
                  )}
                  <button
                    className="at-link"
                    title={t("terminal")}
                    onClick={() => view(delivery.member)}
                  >
                    <TerminalSquare size={14} />
                  </button>
                </div>
              </div>
            )}
            {m.deliveries.map((d) => {
              const seated = !room || !!m.seats?.includes(room.seats[d.member]);
              const latest = onClosed
                ? delivery?.id === d.id
                : last.get(d.member) === d.id && seated;
              if (d.native)
                return (
                  <NativeTurn
                    replies={replies}
                    sending={pending && d.state === "sending"}
                    key={d.id}
                    row={d}
                    at={m.at}
                    quote={
                      !room
                        ? quote
                        : seated
                          ? (text) =>
                              quote(
                                text,
                                team.find((p) => p.id === d.member)?.name,
                              )
                          : undefined
                    }
                    label={room || task ? d.name : undefined}
                    links={task ? undefined : links}
                    onBusy={latest ? nativeBusy : undefined}
                    onUsage={latest ? onUsage : undefined}
                  />
                );
              const recipient =
                room && seated && team.find((p) => p.id !== d.member);
              if (m.terminalOnly && !task && d.state === "sent" && !d.warning)
                return null;
              return (
                <DeliveryCard
                  key={d.id}
                  row={d}
                  chat={!task}
                  links={task ? undefined : links}
                  onUsage={latest ? onUsage : undefined}
                  onClosed={latest ? onClosed : undefined}
                  recompose={
                    !m.terminalOnly && d.machine && recompose
                      ? () => recompose(m.body)
                      : undefined
                  }
                  group={!!room}
                  sentAt={m.at}
                  turn={turn}
                  coreStatus={active ? snapshot?.status : undefined}
                  sending={pending}
                  viewTerminal={
                    !task && latest ? () => view(d.member) : undefined
                  }
                  latest={turn ? !!active : !terminal && latest}
                  restore={
                    !task && !terminal && seated && !latest && !m.terminalOnly
                  }
                  quote={
                    !task && seated
                      ? (text) =>
                          quote(
                            text,
                            room
                              ? team.find((p) => p.id === d.member)?.name
                              : undefined,
                          )
                      : undefined
                  }
                  handoff={
                    recipient
                      ? (text) => handoff(d.member, recipient.id, text)
                      : undefined
                  }
                />
              );
            })}
            {!room && assign && !m.terminalOnly && (
              <button className="at-link" onClick={() => assign(m.body)}>
                {t("toTask")}
              </button>
            )}
          </article>
        );
      })}
    </>
  );
}
