import {createPortal} from "react-dom";
import {ArrowUpCircle, ChevronUp} from "lucide-react";
import type { UpdateRelease } from "../bridge";

interface UpdateBannerProps {
  release: UpdateRelease;
  onClick: () => void;
  variant?: "v027" | "ps5";
}

export function UpdateBanner({release,onClick}:UpdateBannerProps){
  const retry=localStorage.getItem("voltgeist.expected.version")===release.version;
  return createPortal(<button className="vg-release-dock x20-no-drag" data-testid="update-alert-pill" onClick={onClick}>
    <ArrowUpCircle size={22}/><span>{retry?"Retry update":"Update available"} <strong>V{release.version.replace(/^v/i,"")}</strong></span>
    <ChevronUp size={16}/>
  </button>,document.body);
}
