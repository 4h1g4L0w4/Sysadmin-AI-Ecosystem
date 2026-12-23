import type { ToolDef } from "../_tool";
import { debug } from "./debug";
import { digifort } from "./digifort";
import { dockerDebug } from "./docker-debug";
import { ecosystemTools } from "./ecosystem";
import { k8sDebug } from "./k8s-debug";
import { memoryTools } from "./memory";
import { networkDebug } from "./network-debug";
import { patchStatus } from "./patch-status";
import { proxyDebug } from "./proxy-debug";
import { recon } from "./recon";
import { securityAudit } from "./security-audit";
import { sslCheck } from "./ssl-check";

export const allTools: ToolDef[] = [
  debug, recon, dockerDebug, k8sDebug, networkDebug, sslCheck, proxyDebug, patchStatus, securityAudit, digifort,
  ...memoryTools,
  ...ecosystemTools,
];
