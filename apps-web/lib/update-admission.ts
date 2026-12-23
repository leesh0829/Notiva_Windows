import { useLayoutEffect, useRef } from "react";
import { setUpdateBlocker } from "./update-admission-core";
export { reserveUpdate, beginRuntimeRequest } from "./update-admission-core";
export function useUpdateBlocker(active: boolean, message: string) {
  const key = useRef(Symbol());
  useLayoutEffect(() => {
    setUpdateBlocker(key.current, active ? message : null);
    return () => { setUpdateBlocker(key.current, null); };
  }, [active, message]);
}
