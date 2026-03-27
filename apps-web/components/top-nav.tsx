"use client";

import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import useSWR from "swr";

import { hasStoredToken, listFolders, logout } from "@/lib/api";
import { hasUsableApiTarget, subscribeRuntimeConfig } from "@/lib/runtime-config";

function cx(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

export function TopNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const pathname = location.pathname;
  const [query, setQuery] = useState<URLSearchParams>(new URLSearchParams(location.search));
  const [authed, setAuthed] = useState(false);
  const [configured, setConfigured] = useState(false);
  const { data } = useSWR(authed ? "folders" : null, () => listFolders(), { refreshInterval: 10000 });
  const currentView = query.get("view") ?? "all";
  const currentFolder = query.get("folder") ?? "";

  useEffect(() => {
    const syncAuth = () => {
      setAuthed(hasStoredToken());
      setConfigured(hasUsableApiTarget());
    };
    setQuery(new URLSearchParams(location.search));
    syncAuth();
    const unsubscribe = subscribeRuntimeConfig(syncAuth);
    return () => {
      unsubscribe();
    };
  }, [location.search]);

  const folderLinks = useMemo(() => data?.items ?? [], [data?.items]);

  if (!authed) {
    return (
      <div className="flex w-full items-center justify-end gap-4 text-sm text-slate-700">
        <Link
          to="/settings"
          className={cx("transition hover:text-slate-900", pathname.startsWith("/settings") && "font-semibold text-slate-900")}
        >
          설정
        </Link>
        <Link
          to="/login"
          className={cx("transition hover:text-slate-900", pathname.startsWith("/login") && "font-semibold text-slate-900")}
        >
          로그인
        </Link>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-wrap items-center justify-end gap-x-4 gap-y-2 text-sm text-slate-700">
      <Link
        to="/settings"
        className={cx(
          "transition hover:text-slate-900",
          pathname.startsWith("/settings") && "font-semibold text-slate-900",
          !configured && "text-rose-700",
        )}
      >
        앱 설정
      </Link>
      <Link
        to="/dashboard?view=all"
        className={cx(
          "transition hover:text-slate-900",
          pathname.startsWith("/dashboard") && currentView === "all" && !currentFolder && "font-semibold text-slate-900",
        )}
      >
        전체보드
      </Link>
      <Link
        to="/dashboard?view=favorite"
        className={cx(
          "transition hover:text-slate-900",
          pathname.startsWith("/dashboard") && currentView === "favorite" && "font-semibold text-slate-900",
        )}
      >
        중요보드
      </Link>
      <Link
        to="/dashboard?view=trash"
        className={cx(
          "transition hover:text-slate-900",
          pathname.startsWith("/dashboard") && currentView === "trash" && "font-semibold text-slate-900",
        )}
      >
        휴지통
      </Link>
      <Link
        to="/recordings/new"
        className={cx("transition hover:text-slate-900", pathname.startsWith("/recordings/new") && "font-semibold text-slate-900")}
      >
        새 녹음
      </Link>
      <button
        type="button"
        className="transition hover:text-slate-900"
        onClick={() => {
          logout();
          navigate("/login", { replace: true });
        }}
      >
        로그아웃
      </button>
      {folderLinks.length > 0 ? (
        <div className="flex items-center gap-2">
          <span className="text-slate-500">폴더</span>
          <div className="flex max-w-[380px] items-center gap-2 overflow-x-auto whitespace-nowrap">
            {folderLinks.map((folder) => (
              <Link
                key={folder.name}
                to={`/dashboard?view=all&folder=${encodeURIComponent(folder.name)}`}
                className={cx(
                  "rounded-full border border-slate-300 px-2 py-0.5 text-xs text-slate-700 transition hover:border-slate-500",
                  pathname.startsWith("/dashboard") && currentFolder === folder.name && "border-slate-900 bg-slate-900 text-white",
                )}
              >
                {folder.name} ({folder.count})
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
