"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Pencil, Plus, Smartphone, Trash2, X } from "lucide-react";
import {
  deleteAppDownloadLinkAction,
  saveAppDownloadLinkAction,
  setAppDownloadLinkActiveAction,
} from "@/app/admin/actions";
import type { AppDownloadLink, AppDownloadPlatform } from "@/lib/app-downloads";

type LinkDraft = {
  platform: AppDownloadPlatform;
  name: string;
  buttonText: string;
  url: string;
  description: string;
  sortOrder: string;
  isActive: boolean;
};

function createDraft(platform: AppDownloadPlatform, links: AppDownloadLink[]): LinkDraft {
  const largestOrder = links
    .filter((link) => link.platform === platform)
    .reduce((largest, link) => Math.max(largest, link.sortOrder), -1);
  return {
    platform,
    name: "",
    buttonText: {
      android: "Baixar para Android",
      ios: "Baixar para iOS",
      android_tv_box: "Baixar para Android TV e TV Box",
    }[platform],
    url: "",
    description: "",
    sortOrder: String(largestOrder + 1),
    isActive: true,
  };
}

function draftFromLink(link: AppDownloadLink): LinkDraft {
  return {
    platform: link.platform,
    name: link.name,
    buttonText: link.buttonText,
    url: link.url,
    description: link.description ?? "",
    sortOrder: String(link.sortOrder),
    isActive: link.isActive,
  };
}

export function AdminAppDownloadsManager({ links }: { links: AppDownloadLink[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<AppDownloadLink | null>(null);
  const [draft, setDraft] = useState<LinkDraft | null>(null);
  const [pendingId, setPendingId] = useState("");
  const [pendingSave, setPendingSave] = useState(false);
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);

  function startNew(platform: AppDownloadPlatform) {
    setEditing(null);
    setDraft(createDraft(platform, links));
    setMessage("");
  }

  function startEditing(link: AppDownloadLink) {
    setEditing(link);
    setDraft(draftFromLink(link));
    setMessage("");
  }

  async function toggleActive(link: AppDownloadLink) {
    setPendingId(link.id);
    setMessage("");
    const result = await setAppDownloadLinkActiveAction(link.id, !link.isActive);
    setPendingId("");
    setMessage(result.message);
    setMessageIsError(!result.success);
    if (result.success) router.refresh();
  }

  async function removeLink(link: AppDownloadLink) {
    if (!window.confirm(`Remover o link “${link.name}”? Esta ação não pode ser desfeita.`)) return;
    setPendingId(link.id);
    setMessage("");
    const result = await deleteAppDownloadLinkAction(link.id);
    setPendingId("");
    setMessage(result.message);
    setMessageIsError(!result.success);
    if (result.success) router.refresh();
  }

  async function saveLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const sortOrder = Number(draft.sortOrder);
    if (!Number.isSafeInteger(sortOrder) || sortOrder < 0) {
      setMessage("A ordem deve ser um número inteiro igual ou maior que zero.");
      setMessageIsError(true);
      return;
    }

    setPendingSave(true);
    setMessage("");
    const result = await saveAppDownloadLinkAction({
      id: editing?.id ?? null,
      ...draft,
      description: draft.description,
      sortOrder,
    });
    setPendingSave(false);
    setMessage(result.message);
    setMessageIsError(!result.success);
    if (result.success) {
      setDraft(null);
      setEditing(null);
      router.refresh();
    }
  }

  return (
    <>
      {message && <p className={messageIsError ? "form-error" : "admin-feedback"} role="status">{message}</p>}
      <div className="admin-app-downloads">
        {(["android", "ios", "android_tv_box"] as const).map((platform) => {
          const platformLinks = links.filter((link) => link.platform === platform);
          const platformName = {
            android: "Android",
            ios: "iOS",
            android_tv_box: "Android TV e TV Box",
          }[platform];
          return (
            <section aria-labelledby={`app-download-${platform}`} className="admin-app-downloads__platform" key={platform}>
              <header className="admin-app-downloads__heading">
                <div>
                  <p className="eyebrow">Links de download</p>
                  <h3 id={`app-download-${platform}`}><Smartphone aria-hidden="true" size={21} /> {platformName}</h3>
                </div>
                <button className="secondary-button" onClick={() => startNew(platform)} type="button">
                  <Plus aria-hidden="true" size={17} /> Adicionar versão
                </button>
              </header>

              {platformLinks.length ? (
                <div className="admin-app-downloads__list">
                  {platformLinks.map((link) => (
                    <article className="admin-app-download-row" key={link.id}>
                      <div className="admin-app-download-row__main">
                        <div className="admin-app-download-row__title">
                          <h4>{link.name}</h4>
                          <span className={`status-pill${link.isActive ? " status-pill--published" : ""}`}>
                            {link.isActive ? "Ativo" : "Inativo"}
                          </span>
                        </div>
                        <p><strong>Botão:</strong> {link.buttonText} <span>·</span> <strong>Ordem:</strong> {link.sortOrder}</p>
                        {link.description && <p>{link.description}</p>}
                        <code>{link.url}</code>
                      </div>
                      <div className="admin-app-download-row__actions">
                        <button aria-label={`Editar ${link.name}`} className="icon-button" onClick={() => startEditing(link)} title="Editar link" type="button">
                          <Pencil aria-hidden="true" size={18} />
                        </button>
                        <button
                          aria-label={`${link.isActive ? "Desativar" : "Ativar"} ${link.name}`}
                          className="icon-button"
                          disabled={pendingId === link.id}
                          onClick={() => void toggleActive(link)}
                          title={link.isActive ? "Desativar link" : "Ativar link"}
                          type="button"
                        >
                          {link.isActive ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
                        </button>
                        <button aria-label={`Remover ${link.name}`} className="icon-button icon-button--danger" disabled={pendingId === link.id} onClick={() => void removeLink(link)} title="Remover link" type="button">
                          <Trash2 aria-hidden="true" size={18} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="admin-app-downloads__empty">Nenhuma versão cadastrada para {platformName}.</p>
              )}
            </section>
          );
        })}
      </div>

      {draft && (
        <div className="admin-drawer-wrap">
          <button aria-label="Fechar formulário" className="admin-drawer-backdrop" onClick={() => setDraft(null)} type="button" />
          <aside aria-labelledby="app-download-form-title" aria-modal="true" className="admin-drawer" role="dialog">
            <header className="admin-drawer__heading">
              <div>
                <p className="eyebrow">{editing ? "Editar cadastro" : "Novo cadastro"}</p>
                <h2 id="app-download-form-title">{editing ? "Editar link" : "Adicionar versão"}</h2>
              </div>
              <button aria-label="Fechar formulário" className="icon-button" onClick={() => setDraft(null)} type="button"><X aria-hidden="true" size={22} /></button>
            </header>
            <form className="download-link-form" onSubmit={saveLink}>
              <label htmlFor="download-platform">Plataforma</label>
              <select id="download-platform" onChange={(event) => setDraft({ ...draft, platform: event.currentTarget.value as AppDownloadPlatform })} value={draft.platform}>
                <option value="android">Android</option>
                <option value="ios">iOS</option>
                <option value="android_tv_box">Android TV e TV Box</option>
              </select>

              <label htmlFor="download-name">Nome ou identificação</label>
              <input autoComplete="off" id="download-name" maxLength={80} onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })} placeholder="Ex.: Google Play ou versão 2.0" required value={draft.name} />

              <label htmlFor="download-button-text">Texto do botão</label>
              <input autoComplete="off" id="download-button-text" maxLength={80} onChange={(event) => setDraft({ ...draft, buttonText: event.currentTarget.value })} required value={draft.buttonText} />

              <label htmlFor="download-url">URL</label>
              <input autoComplete="url" id="download-url" maxLength={2048} onChange={(event) => setDraft({ ...draft, url: event.currentTarget.value })} placeholder="https://" required type="url" value={draft.url} />
              <p className="download-link-form__hint">Use uma URL HTTPS. Ela será aberta na mesma aba do navegador.</p>

              <label htmlFor="download-description">Versão ou descrição exibida no site (opcional)</label>
              <input autoComplete="off" id="download-description" maxLength={240} onChange={(event) => setDraft({ ...draft, description: event.currentTarget.value })} placeholder="Ex.: Versão 2.1.0" value={draft.description} />
              <p className="download-link-form__hint">Links ativos adicionais aparecem em “Mais versões para baixar” na página inicial.</p>

              <label htmlFor="download-order">Ordem de exibição</label>
              <input id="download-order" min="0" onChange={(event) => setDraft({ ...draft, sortOrder: event.currentTarget.value })} required step="1" type="number" value={draft.sortOrder} />
              <p className="download-link-form__hint">Links com número menor aparecem primeiro dentro da plataforma.</p>

              <label className="download-link-form__active">
                <input checked={draft.isActive} onChange={(event) => setDraft({ ...draft, isActive: event.currentTarget.checked })} type="checkbox" />
                <span>Link ativo na página inicial</span>
              </label>

              {message && messageIsError && <p className="form-error" role="alert">{message}</p>}
              <div className="download-link-form__footer">
                <button className="secondary-button" onClick={() => setDraft(null)} type="button">Cancelar</button>
                <button className="primary-button" disabled={pendingSave} type="submit">{pendingSave ? "Salvando…" : "Salvar link"}</button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </>
  );
}
