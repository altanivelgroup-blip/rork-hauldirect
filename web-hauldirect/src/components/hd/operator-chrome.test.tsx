import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-router", () => ({Link: ({children}: {children:ReactNode}) => <a>{children}</a>,useNavigate:vi.fn()}));
vi.mock("@/components/hd/fleet/workspace", () => ({WorkspaceNav:()=>null}));
vi.mock("@/components/hd/operator-shell",()=>({OperatorBackdrop:()=>null,useOperatorSession:vi.fn()}));
vi.mock("@/components/hd/appearance",()=>({AppearanceButton:({lang}:{lang:string})=><button>{lang==="es"?"Apariencia":"Appearance"}</button>,AppearanceProvider:({children}:{children:ReactNode})=>children}));
import { OperatorBar } from "./operator-chrome";

describe("dispatcher header localization",()=>{
  it("passes the selected Spanish language to Appearance and sign-out",()=>{
    const html=renderToStaticMarkup(<OperatorBar email="owner@example.test" active="schedule" onSignOut={()=>{}} lang="es" compact/>);
    expect(html).toContain("Apariencia");expect(html).toContain("Cerrar sesión");expect(html).not.toContain("Sign out");
  });
  it("retains English as default",()=>{
    const html=renderToStaticMarkup(<OperatorBar email="owner@example.test" active="drivers" onSignOut={()=>{}} compact/>);
    expect(html).toContain("Appearance");expect(html).toContain("Sign out");
  });
});
