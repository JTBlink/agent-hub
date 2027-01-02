import { ProviderCheck } from "./ProviderCheck";
import { agentOptions } from "./providers";
import { RemoveEntry } from "./RemoveEntry";
import { roster, roomMembers, replyMode, initialResponder } from "./rooms";
import { SkillPicker } from "./SkillPicker";
import { useState, useEffect } from "react";
import { Check as Tick, Plus, Users } from "lucide-react";
import { DEFAULT_HERDR_SESSION } from "@app/herdr";
import { remoteSnapshot, type Machine, type RemoteSpace } from "@app/herdr";
import { getErrorMessage } from "../../lib/error";
import {
  type Book,
  type Profile,
  type Room,
  type ProjectRef,
  emptyProfile,
  leaderId,
  matchesMachine,
  uniqueName,
} from "./model";
import { Check, MemberLine, Pick, Page } from "./parts";
import { useText } from "./text";
import { workspace } from "./store";

type Props = { book: Book; back: () => void };
export function ProfileForm({
  book,
  back,
  person,
  machines,
  projects,
  show,
}: {
  person?: Profile;
  machines: Machine[];
  projects: ProjectRef[];
  show: (id: string) => void;
} & Props) {
  const t = useText();
  const [draft, set] = useState(
    () => person ?? emptyProfile(crypto.randomUUID()),
  );
  const [skills, editSkills] = useState(draft.skills.join(", "));
  const [filter, query] = useState("");
  const [spaces, setSpaces] = useState<RemoteSpace[]>([]);
  const [error, report] = useState("");
  const [loading, wait] = useState(false);
  const machine = draft.machine;
  const setField = (patch: Partial<Profile>) =>
    set((prev) => ({ ...prev, ...patch }));
  useEffect(() => {
    let disposed = false;
    if (!machine) return;
    remoteSnapshot(DEFAULT_HERDR_SESSION, machine)
      .then(
        (result) => {
          if (!disposed)
            setSpaces(
              result.spaces.filter((s) => s.folder && s.id !== "standalone"),
            );
        },
        (e) => {
          if (!disposed) report(getErrorMessage(e, t("offline")));
        },
      )
      .finally(() => {
        if (!disposed) wait(false);
      });
    return () => {
      disposed = true;
    };
  }, [machine, t]);
  const invalid =
    !uniqueName(draft.name, book.people, draft.id) ||
    /[@＠]|^(all\b|everyone\b|所有人)/i.test(draft.name.trim());
  const unsupportedAcp =
    draft.tool === "custom_acp" && /^Win/.test(navigator.platform);
  const unavailable =
    unsupportedAcp ||
    draft.links.some(
      (l) => !l.path || !projects.some((p) => p.id === l.projectId),
    );
  const machineKey = machine
    ? JSON.stringify([machine.id, machine.session])
    : "";
  const choices = machines.map(
    (m) =>
      [
        JSON.stringify([m.id, m.session]),
        m.name +
          " · " +
          (m.state === "connected" ? t("connected") : t("offline")),
      ] as [string, string],
  );
  if (machine && !choices.some(([key]) => key === machineKey))
    choices.push([machineKey, machine.name + " · " + t("offline")]);
  function changeMachine(key: string) {
    const choice = machines.find(
      (m) => JSON.stringify([m.id, m.session]) === key,
    );
    if (key && !choice) return;
    const ref = choice
      ? { name: choice.name, id: choice.id, session: choice.session }
      : undefined;
    if (matchesMachine(ref, machine)) return;
    wait(!!ref);
    setSpaces([]);
    report("");
    setField({
      machine: ref,
      links: draft.links.map((l) => ({
        ...l,
        space: undefined,
        path: ref
          ? ""
          : (projects.find((p) => p.id === l.projectId)?.path ?? ""),
      })),
    });
  }
  async function save() {
    const next = {
      ...draft,
      name: draft.name.trim(),
      role: draft.role.trim(),
      skills: Array.from(
        new Set(
          skills
            .split(/[,，、\n]/)
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ),
    };
    await workspace.change((b) => ({
      ...b,
      people: person
        ? b.people.map((m) => (m.id === person.id ? next : m))
        : [...b.people, next],
    }));
    show(next.id);
  }
  return (
    <Page title={person ? t("edit") : t("add")} back={back}>
      <form
        className="at-stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid && !unavailable && draft.role.trim())
            void save().catch(() => {});
        }}
      >
        {!person && (
          <div className="at-line">
            {(["fix", "verify"] as const).map((key) => (
              <button
                type="button"
                key={key}
                className="app-button-secondary"
                onClick={() =>
                  setField({
                    name: t(key + "Name"),
                    role: t(key + "Role"),
                    team: true,
                  })
                }
              >
                {t(key === "fix" ? "addFix" : "addVerify")}
              </button>
            ))}
          </div>
        )}
        <div className="at-pair">
          <label>
            {t("name")}
            <input
              className="app-input"
              maxLength={36}
              required
              value={draft.name}
              onChange={(e) => setField({ name: e.target.value })}
            />
          </label>
          <Pick
            label={t("tool")}
            value={draft.tool}
            options={agentOptions}
            onChange={(key) => {
              const chosen = agentOptions.find(([id]) => id === key);
              if (chosen) setField({ tool: chosen[0] as Profile["tool"] });
            }}
          />
        </div>
        <ProviderCheck key={draft.tool + machineKey} person={draft} />
        {invalid && draft.name && <p role="alert">{t("invalid")}</p>}
        <label>
          {t("role")}
          <textarea
            rows={3}
            maxLength={3000}
            required
            value={draft.role}
            onChange={(e) => setField({ role: e.target.value })}
          />
        </label>
        <Pick
          label={t("machine")}
          value={machineKey}
          options={[["", t("local")], ...choices]}
          onChange={changeMachine}
        />
        {loading && <small>{t("loading")}</small>}
        {error && <p role="alert">{error}</p>}
        <div className="at-line">
          <h2 className="at-fill">
            {t("projects")} · {draft.links.length}
          </h2>
          <input
            type="search"
            className="app-input"
            aria-label={t("searchProject")}
            placeholder={t("searchProject")}
            value={filter}
            onChange={(e) => query(e.target.value)}
          />
        </div>
        <p>{t("projectsHint")}</p>
        <div className="at-list at-projects">
          {projects
            .filter((p) =>
              (p.name + p.path).toLowerCase().includes(filter.toLowerCase()),
            )
            .map((p) => {
              const link = draft.links.find((l) => l.projectId === p.id);
              function patch(update: Partial<Profile["links"][number]>) {
                setField({
                  links: draft.links.map((l) =>
                    l === link ? { ...l, ...update } : l,
                  ),
                });
              }
              return (
                <div key={p.id} className="at-binding">
                  <Check
                    value={!!link}
                    onChange={(on) =>
                      setField({
                        links: on
                          ? [
                              ...draft.links,
                              {
                                projectId: p.id,
                                path: machine ? "" : p.path,
                                memory: "",
                              },
                            ]
                          : draft.links.filter((l) => l !== link),
                      })
                    }
                  >
                    <span className="at-fill">
                      <strong>{p.name}</strong>
                      <small>{p.path}</small>
                    </span>
                  </Check>
                  {link && (
                    <>
                      {machine && (
                        <Pick
                          label={t("space")}
                          value={link.space ?? ""}
                          options={[
                            ["", t("chooseSpace")],
                            ...spaces.map((s): [string, string] => [
                              s.id,
                              s.name + " · " + s.folder,
                            ]),
                            ...(link.space &&
                            !spaces.some((s) => s.id === link.space)
                              ? [[link.space, link.path] as [string, string]]
                              : []),
                          ]}
                          onChange={(id) =>
                            patch({
                              space: id,
                              path:
                                spaces.find((s) => s.id === id)?.folder ?? "",
                            })
                          }
                        />
                      )}
                      {!machine && link.path !== p.path && (
                        <button
                          type="button"
                          className="app-button-secondary"
                          onClick={() => patch({ path: p.path })}
                        >
                          {t("updatePath")} · {link.path}
                        </button>
                      )}
                      <label>
                        {t("projectMemory")} · {p.name}
                        <textarea
                          rows={2}
                          maxLength={3500}
                          value={link.memory}
                          onChange={(e) => patch({ memory: e.target.value })}
                        />
                      </label>
                    </>
                  )}
                </div>
              );
            })}
          {!projects.length && <p>{t("noProjects")}</p>}
          {draft.links
            .filter((l) => !projects.some((p) => p.id === l.projectId))
            .map((l) => (
              <Check
                key={l.projectId}
                value
                onChange={() =>
                  setField({ links: draft.links.filter((x) => x !== l) })
                }
              >
                {t("missing")} · {l.path}
              </Check>
            ))}
        </div>
        {unavailable && (
          <p role="alert">{t(unsupportedAcp ? "customAcp" : "checkLinks")}</p>
        )}
        <label>
          {t("skills")}
          <input
            className="app-input"
            value={skills}
            maxLength={600}
            placeholder={t("skillHint")}
            onChange={(e) => editSkills(e.target.value)}
          />
        </label>
        {!machine && (
          <SkillPicker
            draft={draft}
            projects={projects}
            value={skills}
            onChange={editSkills}
          />
        )}
        <label>
          {t("memory")}
          <textarea
            rows={3}
            maxLength={4000}
            value={draft.memory}
            onChange={(e) => setField({ memory: e.target.value })}
          />
        </label>
        <small>{t("memoryHint")}</small>
        {draft.id !== leaderId && (
          <Check value={draft.team} onChange={(team) => setField({ team })}>
            {t("join")} {book.team}
          </Check>
        )}
        <div className="at-actions">
          <button className="app-button-secondary" type="button" onClick={back}>
            {t("cancel")}
          </button>
          <button
            className="app-button-primary"
            disabled={invalid || unavailable || !draft.role.trim()}
          >
            {t("save")}
          </button>
        </div>
      </form>
      {person && person.id !== leaderId && (
        <RemoveEntry book={book} id={person.id} done={() => show(leaderId)} />
      )}
    </Page>
  );
}
export function RosterForm({
  dialog,
  book,
  back,
  room,
  team,
  removed,
  open,
}: {
  dialog?: boolean;
  room?: Room;
  team: boolean;
  removed: () => void;
  open: (id: string) => void;
} & Props) {
  const t = useText();
  const [name, rename] = useState(team ? book.team : (room?.name ?? ""));
  const [ids, select] = useState(() =>
    team
      ? book.people.filter((m) => m.team).map((m) => m.id)
      : (room?.ids ?? []),
  );
  const [query, search] = useState("");
  const available = book.people.filter((p) =>
    [p.name, p.role, p.tool, p.machine?.name]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  );
  const picked = roomMembers(ids, book.people);
  const replyTo = room
    ? replyMode(ids, room.replyTo)
    : initialResponder(picked)?.id;
  const responder = picked.find((p) => p.id === replyTo);
  const minimum = room ? 1 : 2;
  const suggested = picked.map((m) => m.name).join(" · ");
  const title = name.trim() || (!team ? suggested.slice(0, 64) : "");
  const valid = team
    ? !!title
    : ids.length >= minimum &&
      picked.length === ids.length &&
      uniqueName(title, book.rooms, room?.id ?? "");
  async function save() {
    if (team) {
      await workspace.change((b) => ({
        ...b,
        team: title,
        people: b.people.map((m) => ({ ...m, team: ids.includes(m.id) })),
      }));
      back();
    } else {
      const next = roster(title, ids, room);
      if (replyTo) next.replyTo = replyTo;
      const { id } = next;
      await workspace.change((b) => {
        if (room && !b.rooms.includes(room)) throw new Error(t("changed"));
        return {
          ...b,
          rooms: room
            ? b.rooms.map((r) => (r.id === id ? next : r))
            : [...b.rooms, next],
        };
      });
      open(id);
    }
  }
  const fields = (
    <>
      <label>
        {t("name")}
        <input
          className="app-input"
          maxLength={64}
          placeholder={team ? undefined : suggested}
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      <p>
        {team
          ? t("teamHint")
          : room && room.replyTo !== replyMode(ids, room.replyTo)
            ? t("removedResponder")
            : responder
              ? t("defaultResponder").replace("{name}", () => responder.name)
              : t(room ? "roomHint" : "newRoomHint")}
      </p>
      <input
        className="app-input"
        type="search"
        aria-label={t("search")}
        placeholder={t("search")}
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="at-list">
        {!available.length && <p role="status">{t("empty")}</p>}
        {available.map((p) => (
          <button
            className="at-row"
            key={p.id}
            aria-pressed={ids.includes(p.id)}
            disabled={team && p.id === leaderId}
            onClick={() =>
              select(
                ids.includes(p.id)
                  ? ids.filter((id) => id !== p.id)
                  : [...ids, p.id],
              )
            }
          >
            <MemberLine person={p} />
            {team && p.id === leaderId ? (
              <span className="at-line">
                <Users size={15} />
                {t("leader")}
              </span>
            ) : ids.includes(p.id) ? (
              <Tick size={16} />
            ) : (
              <Plus size={16} />
            )}
          </button>
        ))}
      </div>
      {!team && ids.length < minimum && (
        <small>{t(room ? "keepMember" : "roomMinimum")}</small>
      )}
      {!valid && ids.length >= minimum && <p role="alert">{t("invalid")}</p>}
      <div className="at-actions">
        <button
          className="app-button-primary"
          disabled={!valid}
          onClick={() => void save().catch(() => {})}
        >
          {t("save")}
        </button>
      </div>
      {room && <RemoveEntry book={book} id={room.id} done={removed} />}
    </>
  );
  return dialog ? (
    <div className="at-stack">{fields}</div>
  ) : (
    <Page
      title={team ? t("teamSettings") : room ? t("roomSettings") : t("newRoom")}
      back={back}
    >
      {fields}
    </Page>
  );
}
