import { ifAccess, runReport, sec, sshProps } from "../_ssh";
import { InputError, safeParam, schema, str, type ToolDef } from "../_tool";

const K8S_NAME = /^[a-z0-9][a-z0-9.\-]*$/;
const K = "kubectl --request-timeout=15s";

export const k8sDebug: ToolDef = {
  name: "k8s-debug",
  description:
    "Diagnóstico de Kubernetes por SSH a un host con kubectl, solo lectura: nodos, pods, workloads, services, ingress, eventos y consumo. Con pod (y namespace) agrega describe, logs actuales y logs del contenedor anterior, útil ante CrashLoopBackOff, ImagePullBackOff o pods Pending.",
  input: schema(
    { ...sshProps, namespace: str("Namespace. Omitir para ver todos"), pod: str("Pod a inspeccionar. Requiere namespace") },
    ["host"],
  ),
  async execute(input, ctx) {
    if (input.pod && !input.namespace) throw new InputError("pod requiere namespace");
    const ns = input.namespace ? safeParam(input.namespace, "namespace", K8S_NAME) : undefined;
    const pod = input.pod ? safeParam(input.pod, "pod", K8S_NAME) : undefined;
    const flag = ns ? `-n ${ns}` : "--all-namespaces";
    const script = pod
      ? [
          sec(`POD ${ns}/${pod}`, `${K} describe pod ${pod} -n ${ns}`),
          sec("LOGS (ultimas 80 por contenedor)", `${K} logs ${pod} -n ${ns} --all-containers --prefix --tail=80`),
          sec("LOGS DEL CONTENEDOR ANTERIOR (ultimas 60)", `${K} logs ${pod} -n ${ns} --all-containers --prefix --tail=60 --previous`),
          sec("CONSUMO", `${K} top pod ${pod} -n ${ns} --containers`),
        ]
      : [
          sec("NODOS", `${K} get nodes -o wide`),
          sec("PODS CON PROBLEMAS", `${K} get pods ${flag} -o wide | awk 'NR==1 || !/ (Running|Completed) /'`),
          sec("PODS", `${K} get pods ${flag} -o wide`),
          sec("WORKLOADS", `${K} get deployments,statefulsets,daemonsets ${flag}`),
          sec("SERVICES E INGRESS", `${K} get services,ingress ${flag}`),
          sec("PVC", `${K} get pvc ${flag}`),
          sec("EVENTOS WARNING (ultimos 50)", `${K} get events ${flag} --field-selector type=Warning --sort-by=.lastTimestamp | tail -50`),
          sec("CONSUMO", `${K} top nodes`, `${K} top pods ${flag} --sort-by=memory | head -30`),
        ];
    return runReport(input, ifAccess("KUBERNETES", `${K} get --raw /version`, script.join("\n")), { label: pod ? `k8s-debug ${ns}/${pod}` : "k8s-debug", timeoutMs: 120_000, ...ctx });
  },
};
