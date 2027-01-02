import { expect, it } from "vitest";
import { chatIdentityFor, matchesChat } from "../chatMachines";
import { roster } from "../rooms";

it("lists remote machines once and keeps each group member searchable", () => {
  const machine = { id: "r1", name: "Build-01" };
  const people = [
    { id: "a", name: "Alpha" },
    { id: "b", name: "Beta", machine },
    { id: "c", name: "Gamma", machine },
    { id: "d", name: "Delta", machine: { id: "r2", name: "" } },
  ];
  const identify = chatIdentityFor(people, (key) => key);
  expect(identify(people[0]).label).toBe("");
  expect(identify(roster("Local team", ["a"])).label).toBe("");
  const remote = identify(roster("Builders", ["b", "c", "d"]));
  expect(remote.label).toBe("remote · Build-01, r2");
  expect(matchesChat(remote, "build-01")).toBe(true);
  expect(matchesChat(remote, "gamma")).toBe(true);
  expect(matchesChat(remote, "alpha")).toBe(false);
  const mixed = identify(roster("Team", ["a", "b"]));
  expect(mixed.label).toBe("includesRemote · Build-01");
  expect(mixed.details).toBe("Alpha · local\nBeta · Build-01");
});
