import { getDb } from '@/hooks/useDb';
import type { StyleTemplate, UserArticle } from '@/types';

export async function getAllTemplates(): Promise<StyleTemplate[]> {
  const db = await getDb();
  console.log('[getAllTemplates] Querying style_templates...');
  const rows = await db.select<
    {
      id: string;
      name: string;
      description: string;
      source_type: string;
      structure_json: string;
      form_schema: string;
      co_creation_prompt: string;
      sample_snippets: string;
      created_at: number;
      updated_at: number;
    }[]
  >('SELECT * FROM style_templates ORDER BY created_at DESC');

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    sourceType: r.source_type as 'built-in' | 'user-generated',
    structureJson: JSON.parse(r.structure_json || '{}'),
    formSchema: JSON.parse(r.form_schema || '[]'),
    coCreationPrompt: r.co_creation_prompt,
    sampleSnippets: r.sample_snippets,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function saveTemplate(template: StyleTemplate): Promise<void> {
  console.log('[saveTemplate] Saving template:', template.id, template.name);
  const db = await getDb();
  await db.execute(
    `INSERT OR REPLACE INTO style_templates
     (id, name, description, source_type, structure_json, form_schema, co_creation_prompt, sample_snippets, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      template.id,
      template.name,
      template.description,
      template.sourceType,
      JSON.stringify(template.structureJson),
      JSON.stringify(template.formSchema),
      template.coCreationPrompt,
      template.sampleSnippets,
      template.createdAt,
      template.updatedAt,
    ],
    { table: 'style_templates', ids: [template.id], deleted: false },
  );
  console.log('[saveTemplate] Saved successfully:', template.id);
}

export async function deleteTemplate(id: string): Promise<void> {
  const db = await getDb();
  await db.execute('DELETE FROM style_templates WHERE id = ?', [id], { table: 'style_templates', ids: [id], deleted: true });
}

export async function getAllUserArticles(): Promise<UserArticle[]> {
  const db = await getDb();
  const rows = await db.select<
    {
      id: string;
      title: string;
      source_url: string;
      content: string;
      template_id: string;
      tags: string;
      created_at: number;
    }[]
  >('SELECT * FROM user_articles ORDER BY created_at DESC');
  return rows.map((r) => {
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(r.tags || '[]');
      if (Array.isArray(parsed)) tags = parsed;
    } catch {
      // ignore parse error
    }
    return {
      id: r.id,
      title: r.title,
      sourceUrl: r.source_url,
      content: r.content,
      templateId: r.template_id,
      tags,
      createdAt: r.created_at,
    };
  });
}

export async function saveUserArticle(article: UserArticle, options?: { sync?: boolean }): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT OR REPLACE INTO user_articles (id, title, source_url, content, template_id, tags, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      article.id,
      article.title,
      article.sourceUrl,
      article.content,
      article.templateId,
      JSON.stringify(article.tags),
      article.createdAt,
    ],
    options?.sync === false ? undefined : { table: 'user_articles', ids: [article.id], deleted: false },
  );
}

export async function deleteUserArticle(id: string, options?: { sync?: boolean }): Promise<void> {
  const db = await getDb();
  await db.execute(
    'DELETE FROM user_articles WHERE id = ?',
    [id],
    options?.sync === false ? undefined : { table: 'user_articles', ids: [id], deleted: true },
  );
}

/** Read-only source port: never returns params, HTML, API configuration or session checkpoints. */
export async function readEditorialLibraryDocument(documentId: string): Promise<{ documentId: string; title: string; text: string; complete: boolean; kind: 'library' | 'legacy_draft' } | undefined> {
  const db = await getDb();
  if (documentId.startsWith('article:')) {
    const rows = await db.select<{ id: string; title: string; content: string }[]>('SELECT id, title, content FROM user_articles WHERE id = ?', [documentId.slice(8)]);
    const row = rows[0]; return row ? { documentId, title: row.title, text: row.content, complete: true, kind: 'library' } : undefined;
  }
  if (documentId.startsWith('draft:')) {
    const rows = await db.select<{ id: string; params_json: string; content_text: string }[]>("SELECT id, params_json, content_text FROM generated_drafts WHERE id = ? AND mode != 'generator-session'", [documentId.slice(6)]);
    const row = rows[0]; if (!row) return undefined;
    let title = '未命名'; try { const params: unknown = JSON.parse(row.params_json || '{}'); if (params && typeof params === 'object' && 'title' in params && typeof params.title === 'string') title = params.title; } catch { /* keep display fallback */ }
    return { documentId, title, text: row.content_text, complete: true, kind: 'legacy_draft' };
  }
  return undefined;
}
