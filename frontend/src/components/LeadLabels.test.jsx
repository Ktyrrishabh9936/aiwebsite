import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { LeadLabels, stageMover } from "./LeadParts";

jest.mock("react-router-dom", () => ({ Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }), { virtual: true });
jest.mock("../lib/api", () => ({ __esModule: true, API: "", formatError: (value) => value, default: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn() } }));
jest.mock("./SalesTeam", () => ({ useSalesPeople: () => [] }));

test("the top of a lead marks the tags and the stage move the AI made", async () => {
  const box = document.createElement("div"); document.body.appendChild(box);
  const lead = { id: "l1", tags: ["VIP", "Hot Lead", "Site Visit Requested"], ai_tags: ["Hot Lead", "Site Visit Requested"],
    stage_history: [{ from: "new", to: "contacted", by: "AI", source: "ai_call", at: "2026-12-14T11:52:26Z" }] };
  const settings = { states: [{ key: "new", label: "New" }, { key: "contacted", label: "Contacted" }], tag_library: [] };
  await act(async () => createRoot(box).render(<LeadLabels wsId="w1" lead={lead} settings={settings} onLead={() => {}} />));
  const chips = [...box.querySelectorAll(".lx-tag")];
  expect(chips.map((chip) => [chip.textContent.replace("×", ""), chip.title])).toEqual([["VIP", "Added by your team"], ["Hot Lead", "Added by AI"], ["Site Visit Requested", "Added by AI"]]);
  expect(box.querySelector(".lx-labels-note").textContent).toContain("2 tags added by AI");
  expect(box.querySelector(".lx-labels-note").textContent).toContain("Stage New → Contacted · by AI after a call");
});

test("stage moves name who made them", () => {
  expect(stageMover({ source: "ai_manager", by: "AI Manager" })).toBe("AI Manager");
  expect(stageMover({ source: "manual", by: "Sarah" })).toBe("Sarah");
  expect(stageMover({ source: "bulk" })).toBe("a bulk change");
  expect(stageMover({ source: "manual" })).toBe("your team");
});
