"use client";

import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

import { hasStoredToken } from "@/lib/api";
import { hasUsableApiTarget } from "@/lib/runtime-config";

export default function HomePage() {
  const navigate = useNavigate();

  useEffect(() => {
    if (!hasUsableApiTarget()) {
      navigate("/settings", { replace: true });
      return;
    }
    navigate(hasStoredToken() ? "/dashboard" : "/login", { replace: true });
  }, [navigate]);

  return <p className="text-sm text-slate-600">앱 환경을 확인하는 중...</p>;
}
