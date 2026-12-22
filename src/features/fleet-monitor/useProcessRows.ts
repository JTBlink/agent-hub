import { useLayoutEffect, useRef, useState } from "react";
import type { FleetProcess } from "./api";
import { processRows, type ProcessSort } from "./processRows";

export function useProcessRows(processes: FleetProcess[]) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [sort, setSort] = useState<ProcessSort>("cpu_percent");
  const [ascending, setAscending] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const previous = useRef<{
    query: string;
    top: number;
    name: string;
    sort: ProcessSort;
    ascending: boolean;
  } | null>(null);
  const rows = processRows(processes, {
    query,
    group,
    selected,
    sort,
    ascending,
  });

  useLayoutEffect(() => {
    if (selected !== null) {
      back.current?.focus();
    } else if (previous.current && list.current) {
      const { name, top } = previous.current;
      list.current.scrollTop = top;
      const trigger = Array.from(
        list.current.querySelectorAll("button[data-name]"),
      ).find((item) => item.getAttribute("data-name") === name);
      if (trigger instanceof HTMLButtonElement)
        trigger.focus({ preventScroll: true });
      previous.current = null;
    }
  }, [selected]);
  function changeSort(key: ProcessSort) {
    setAscending(key === sort && !ascending);
    setSort(key);
    if (list.current) list.current.scrollTop = 0;
  }
  function select(name: string) {
    previous.current = {
      query,
      top: list.current?.scrollTop ?? 0,
      name,
      sort,
      ascending,
    };
    if (list.current) list.current.scrollTop = 0;
    setQuery("");
    setSelected(name);
  }
  function restore() {
    if (previous.current) {
      setSort(previous.current.sort);
      setAscending(previous.current.ascending);
      setQuery(previous.current.query);
    }
    setSelected(null);
  }
  return {
    query,
    setQuery: (text: string) => {
      setQuery(text);
      if (list.current) list.current.scrollTop = 0;
    },
    group,
    setGroup,
    selected,
    sort,
    ascending,
    list,
    back,
    rows,
    select,
    changeSort,
    restore,
  };
}
