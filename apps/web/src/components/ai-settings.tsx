"use client";

import { useEffect, useState } from "react";
import {
  AI_DEFAULT_MODELS,
  AI_PROVIDER_NAMES,
  AI_PROVIDERS,
  isPaidProvider,
  type AiProvider,
  type AiSettingsPayload,
} from "@/lib/ai-settings";
import { postJson, useApi } from "@/lib/use-api";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { OptionSelect } from "./ui/option-select";

export function AiSettings() {
  const { data, error, loading, refresh } = useApi<AiSettingsPayload>("/api/settings");
  const [provider, setProvider] = useState<AiProvider>("anthropic");
  const [model, setModel] = useState(AI_DEFAULT_MODELS.anthropic);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    if (!data) return;
    setProvider(data.aiProvider);
    setModel(data.aiModel);
  }, [data]);

  const connection = data?.aiConnections[provider];
  const environment = connection?.source === "environment";
  const terminal = !isPaidProvider(provider);
  const name = AI_PROVIDER_NAMES[provider];
  const disabled = busy || loading || !data;

  const save = async (remove = false) => {
    setBusy(true);
    setFailure("");
    setSaved("");
    try {
      await postJson(
        "/api/settings",
        remove
          ? {
              [`${provider}Key`]: null,
            }
          : {
              aiProvider: provider,
              aiModel: model.trim(),
              ...(apiKey.trim() ? { [`${provider}Key`]: apiKey.trim() } : {}),
            },
        "PATCH",
      );
      setApiKey("");
      setSaved(remove ? `${name} key removed.` : `${name} settings saved.`);
      refresh();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "Couldn’t save AI settings.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card id="ai-settings" className="scroll-mt-24">
      <CardHeader>
        <CardTitle>AI</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-body text-muted-foreground">
          Recaps, trade critiques, and “ask your journal”. “Claude Code (terminal)” runs the local
          claude command on this computer with your Claude login and needs no API key. “Ollama
          (local)” runs a model on this computer. Anthropic and OpenAI are paid APIs that use your
          own key, encrypted at rest, and only run when you choose them here.
        </p>
        {data && (
          <p className="text-meta text-muted-foreground">
            Active provider: {AI_PROVIDER_NAMES[data.aiProvider]} ·{" "}
            {data.aiProvider === "claude-code"
              ? "Uses the local claude command"
              : data.aiProvider === "ollama"
                ? "Uses the model on this computer"
                : data.aiConfigured
                  ? "Key configured"
                  : "Not configured"}{" "}
            · AI runs today: {data.aiUsageToday}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="ai-provider">Provider</Label>
            <OptionSelect
              id="ai-provider"
              value={provider}
              disabled={disabled}
              onValueChange={(value) => {
                const next = value as AiProvider;
                setProvider(next);
                setModel(data?.aiConnections[next].model ?? AI_DEFAULT_MODELS[next]);
                setApiKey("");
                setSaved("");
                setFailure("");
              }}
            >
              {AI_PROVIDERS.map((id) => (
                <option key={id} value={id}>
                  {AI_PROVIDER_NAMES[id]}
                  {isPaidProvider(id) ? " · Paid API" : ""}
                </option>
              ))}
            </OptionSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ai-model">Model ID</Label>
            <Input
              id="ai-model"
              value={model}
              disabled={disabled}
              placeholder={AI_DEFAULT_MODELS[provider]}
              onChange={(event) => {
                setModel(event.target.value);
                setSaved("");
              }}
            />
          </div>
        </div>
        <p className="text-meta text-muted-foreground">
          {provider === "ollama"
            ? "Name of a model installed in Ollama, e.g. llama3.1. Ollama must be running on this computer."
            : terminal
              ? "Model alias for the claude command, e.g. sonnet, opus or haiku."
              : "Paid API: every call is billed to your provider account. Use a text model available to it. Each provider keeps its own model and key."}
        </p>
        {!terminal && (
          <div className="space-y-1">
            <Label htmlFor="ai-api-key">{name} API key</Label>
            <Input
              id="ai-api-key"
              type="password"
              value={apiKey}
              disabled={disabled || environment}
              onChange={(event) => {
                setApiKey(event.target.value);
                setSaved("");
              }}
              placeholder={
                connection?.configured
                  ? "Key configured"
                  : provider === "anthropic"
                    ? "sk-ant-…"
                    : "sk-…"
              }
              autoComplete="off"
              spellCheck={false}
            />
            <p className="text-meta text-muted-foreground">
              {environment
                ? `Using ${provider === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY"} from the server environment. Change or remove that variable on the server to update the key.`
                : connection?.configured
                  ? "Leave blank to keep your saved key, or enter a replacement."
                  : "Add your API key, then save to use this provider."}
            </p>
          </div>
        )}
        {(error || failure) && (
          <p role="alert" className="text-meta text-danger-text">
            {failure || error}
          </p>
        )}
        {saved && (
          <p role="status" className="text-meta text-profit-text">
            {saved}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={
              disabled || !model.trim() || (!terminal && !apiKey.trim() && !connection?.configured)
            }
            onClick={() => save()}
          >
            {busy ? "Saving…" : "Save AI settings"}
          </Button>
          {!terminal && connection?.source === "saved" && (
            <Button variant="outline" disabled={disabled} onClick={() => save(true)}>
              Remove {name} key
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
