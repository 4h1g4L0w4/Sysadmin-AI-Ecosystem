import { Plugin } from "@opencode/plugin";
import { mustAsk } from "../lib/_guard";
import { runTool } from "../lib/_run";
import { allTools } from "../lib/tools";

/**
 * Único punto de contacto con OpenCode (API V2). La lógica está en ../lib y no depende de él.
 * Todo archivo en este directorio se carga como plugin: los helpers van en ../lib.
 */
export default Plugin.define({
  id: "sysadmin",
  async setup(ctx) {
    // Corre después de las reglas y de las aprobaciones guardadas. Un deny configurado es definitivo y no llega acá.
    await ctx.permission.hook("evaluate", async (event) => {
      const reason = event.effect === "allow" ? mustAsk(event.action, event.resources) : undefined;
      if (!reason) return;
      event.effect = "ask";
      event.message = reason;
    });

    await ctx.tool.transform((editor) => {
      for (const tool of allTools) {
        editor.add({
          name: tool.name,
          description: tool.description,
          input: tool.input,
          // Expuestas directamente al modelo, igual que las tools integradas.
          options: { codemode: false },
          async execute(input: unknown, context: any) {
            // OpenCode no aplica permisos a las tools de plugins: cada una pide el suyo.
            // Si se rechaza, el error se propaga y OpenCode se lo informa al modelo.
            const resource = tool.confirm?.(input);
            if (resource) {
              await ctx.permission.assert({
                sessionID: context.sessionID,
                agent: context.agent,
                source: { type: "tool", messageID: context.messageID, id: context.id },
                action: tool.name,
                resources: [resource],
              });
            }
            return { content: await runTool(tool, input, { signal: context?.signal }) };
          },
        });
      }
    });
  },
});
