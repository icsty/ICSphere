
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const config = { maxDuration: 30 };

type ResourceRequest = IncomingMessage & { body?: unknown };

class RequestError extends Error {
    status: number;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

const projectUrl = 'https://crzgazzspwarsbjvtfsl.supabase.co';
const bucket = 'academic-resources';
const maxFileBytes = 10 * 1024 * 1024;
const maxBodyBytes = 32 * 1024;
const signedUrlSeconds = 300;

const fileTypes: Record<string, { mime: string; extension: string }> = {
    'application/pdf': { mime: 'application/pdf', extension: 'pdf' },
    'application/msword': { mime: 'application/msword', extension: 'doc' },
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', extension: 'docx' },
    'application/vnd.ms-powerpoint': { mime: 'application/vnd.ms-powerpoint', extension: 'ppt' },
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', extension: 'pptx' },
    'application/vnd.ms-excel': { mime: 'application/vnd.ms-excel', extension: 'xls' },
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx' },
};

const resourceFields = 'id,title,description,category,subject,resource_type,file_path,external_url,status,created_by,created_at,updated_at';

function send(response: ServerResponse, status: number, result: unknown) {
    response.statusCode = status;
    response.end(JSON.stringify(result));
}

async function readBody(request: ResourceRequest): Promise<Record<string, unknown>> {
    if (Number(request.headers['content-length']) > maxBodyBytes) {
        throw new RequestError(413, 'The request is too large.');
    }

    let value = request.body;

    if (value === undefined) {
        const chunks: Buffer[] = [];
        let size = 0;

        for await (const chunk of request) {
            const part = Buffer.from(chunk);
            size += part.length;

            if (size > maxBodyBytes) {
                throw new RequestError(413, 'The request is too large.');
            }

            chunks.push(part);
        }

        value = Buffer.concat(chunks);
    }

    if (Buffer.isBuffer(value)) value = value.toString('utf8');

    if (typeof value === 'string') {
        if (Buffer.byteLength(value) > maxBodyBytes) {
            throw new RequestError(413, 'The request is too large.');
        }

        try {
            value = JSON.parse(value);
        } catch {
            throw new RequestError(400, 'Invalid request.');
        }
    }

    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new RequestError(400, 'Invalid request.');
    }

    return value as Record<string, unknown>;
}

function cleanText(value: unknown, maximum: number, label: string, required = true): string {
    if (typeof value !== 'string') {
        if (!required && (value === null || value === undefined)) return '';
        throw new RequestError(400, `Enter a valid ${label}.`);
    }

    const result = value.normalize('NFC').trim();

    // Reject control characters and hidden direction overrides.
    // oxlint-disable-next-line no-control-regex
    if (result.length > maximum || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>]/u.test(result)) {
        throw new RequestError(400, `Check ${label} for unsupported characters or text that is too long.`);
    }

    if (required && !result) {
        throw new RequestError(400, `Enter a ${label}.`);
    }

    return result;
}

function validResourceId(value: unknown): value is string {
    return typeof value === 'string'
        && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validStoragePath(value: unknown): value is string {
    return typeof value === 'string'
        && value.length <= 300
        && value.split('/').length === 2
        && value.split('/').every(part => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..');
}

function validateExternalUrl(value: unknown): string {
    const raw = cleanText(value, 2000, 'the resource URL');

    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        throw new RequestError(400, 'Enter a valid resource URL.');
    }

    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
        throw new RequestError(400, 'Resource links must use a valid HTTPS address.');
    }

    return url.toString();
}

function fileExtension(value: unknown): { mime: string; extension: string } {
    if (typeof value !== 'string') {
        throw new RequestError(400, 'Choose a supported document.');
    }

    const result = fileTypes[value];
    if (!result) {
        throw new RequestError(415, 'Only PDF, Word, PowerPoint, and Excel documents are supported.');
    }

    return result;
}

function validateResource(input: Record<string, unknown>) {
    const title = cleanText(input.title, 150, 'the resource title');
    const description = cleanText(input.description ?? '', 2000, 'the description', false);
    const category = cleanText(input.category, 80, 'the category');
    const subject = cleanText(input.subject ?? '', 80, 'the subject', false) || null;

    if (input.resource_type !== 'file' && input.resource_type !== 'link') {
        throw new RequestError(400, 'Choose a file or external link.');
    }

    if (input.status !== 'draft' && input.status !== 'published') {
        throw new RequestError(400, 'Choose draft or published status.');
    }

    if (input.resource_type === 'file') {
        if (!validStoragePath(input.file_path)) {
            throw new RequestError(400, 'Upload a valid resource file first.');
        }

        if (input.external_url !== undefined && input.external_url !== null) {
            throw new RequestError(400, 'A file resource cannot also contain an external URL.');
        }

        return {
            title, description, category, subject,
            resource_type: 'file' as const,
            file_path: input.file_path,
            external_url: null,
            status: input.status,
        };
    }

    return {
        title, description, category, subject,
        resource_type: 'link' as const,
        file_path: null,
        external_url: validateExternalUrl(input.external_url),
        status: input.status,
    };
}

async function verifyUploadedFile(database: SupabaseClient<any>, path: string) {
    const result = await database.storage.from(bucket).download(path);

    if (result.error || !result.data) {
        throw new RequestError(400, 'The uploaded file could not be found. Upload it again.');
    }

    const file = result.data;

    if (!file.size || file.size > maxFileBytes) {
        throw new RequestError(413, 'The document must be no larger than 10 MB.');
    }

    const mime = file.type.toLowerCase();
    const expected = fileTypes[mime];

    if (!expected || !path.toLowerCase().endsWith(`.${expected.extension}`)) {
        throw new RequestError(415, 'The uploaded document type does not match its file name.');
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const isPdf = mime === 'application/pdf'
        && bytes.subarray(0, 5).toString('ascii') === '%PDF-';
    const isOle = ['application/msword', 'application/vnd.ms-powerpoint', 'application/vnd.ms-excel'].includes(mime)
        && bytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    const isOfficeOpenXml = ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'].includes(mime)
        && bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

    if (!isPdf && !isOle && !isOfficeOpenXml) {
        throw new RequestError(415, 'The uploaded file does not appear to be a valid supported document.');
    }
}

async function addDownloadUrls(database: SupabaseClient<any>, resources: Record<string, unknown>[]) {
    return Promise.all(resources.map(async resource => {
        if (resource.resource_type !== 'file' || typeof resource.file_path !== 'string') {
            return { ...resource, downloadUrl: null };
        }

        const result = await database.storage.from(bucket)
            .createSignedUrl(resource.file_path, signedUrlSeconds, { download: true });

        return {
            ...resource,
            downloadUrl: result.error ? null : result.data.signedUrl,
        };
    }));
}

export default async function handler(request: ResourceRequest, response: ServerResponse) {
    response.setHeader('Cache-Control', 'no-store, private');
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('X-Content-Type-Options', 'nosniff');

    try {
        if (!['GET', 'POST'].includes(request.method || '')) {
            response.setHeader('Allow', 'GET, POST');
            throw new RequestError(405, 'Method not allowed.');
        }

        const authorization = request.headers.authorization;
        if (!authorization?.startsWith('Bearer ') || authorization.length > 8192) {
            throw new RequestError(401, 'Sign in to continue.');
        }

        const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
        const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

        if (process.env.SUPABASE_URL !== projectUrl || !secret) {
            throw new RequestError(503, 'Academic resources are temporarily unavailable.');
        }

        const token = authorization.slice(7);
        const globalOptions = {
            fetch: (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
                fetch(input, { ...init, signal: AbortSignal.timeout(12000) }),
        };

        const database = createClient(projectUrl, secret, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: globalOptions,
        });

        const { data: identity, error: authError } = await database.auth.getUser(token);

        if (authError || !identity.user?.email || !identity.user.email_confirmed_at) {
            throw new RequestError(401, 'Your session could not be verified. Sign in again.');
        }

        const { data: account, error: accountError } = await database
            .from('users')
            .select('id,role,status')
            .eq('auth_user_id', identity.user.id)
            .maybeSingle();

        if (accountError) {
            throw new RequestError(503, 'Your account status could not be checked.');
        }

        const admin = account?.role === 'ADMIN' && account.status === 'ACTIVE';
        const student = account?.role === 'STUDENT' && account.status === 'ACTIVE';

        if (!admin && !student) {
            throw new RequestError(403, 'An active ICSphere account is required.');
        }

        if (request.method === 'GET') {
            if (student) {
                if (!publishableKey) {
                    throw new RequestError(503, 'Student resource access is temporarily unavailable.');
                }

                const studentClient = createClient(projectUrl, publishableKey, {
                    accessToken: async () => token,
                    global: globalOptions,
                });

                const approval = await studentClient.rpc('is_approved_student');

                if (approval.error) {
                    throw new RequestError(503, 'Your student approval could not be checked.');
                }

                if (approval.data !== true) {
                    throw new RequestError(403, 'An approved student account is required.');
                }
            }

            let query = database.from('academic_resources')
                .select(resourceFields)
                .order('created_at', { ascending: false });

            if (student) query = query.eq('status', 'published');

            const result = await query;

            if (result.error) {
                throw new RequestError(503, 'Academic resources could not be loaded.');
            }

            const resources = await addDownloadUrls(database, result.data ?? []);
            return send(response, 200, { resources });
        }

        if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] || '')) {
            throw new RequestError(415, 'Send a JSON request.');
        }

        const input = await readBody(request);

        if (!admin || !account) {
            throw new RequestError(403, 'Administrator access is required.');
        }

        if (input.action === 'prepare-upload') {
            const file = fileExtension(input.contentType);
            const fileName = cleanText(input.fileName, 180, 'the file name');
            const size = Number(input.size);

            if (!Number.isSafeInteger(size) || size < 1 || size > maxFileBytes) {
                throw new RequestError(413, 'Choose a document no larger than 10 MB.');
            }

            const suppliedExtension = fileName.split('.').pop()?.toLowerCase();
            if (suppliedExtension !== file.extension) {
                throw new RequestError(415, 'The file extension does not match the selected document type.');
            }

            const path = `${account.id}/${randomUUID()}.${file.extension}`;
            const upload = await database.storage.from(bucket).createSignedUploadUrl(path);

            if (upload.error) {
                throw new RequestError(503, 'A secure upload link could not be created.');
            }

            return send(response, 200, {
                path,
                token: upload.data.token,
                signedUrl: upload.data.signedUrl,
            });
        }

        if (input.action === 'create') {
            const resource = validateResource(input);

            if (resource.resource_type === 'file') {
                if (!resource.file_path.startsWith(`${account.id}/`)) {
                    throw new RequestError(403, 'The uploaded file does not belong to this administrator.');
                }

                await verifyUploadedFile(database, resource.file_path);
            }

            const result = await database.from('academic_resources')
                .insert({ ...resource, created_by: account.id })
                .select(resourceFields)
                .single();

            if (result.error) {
                throw new RequestError(503, 'The resource could not be saved.');
            }

            const [resourceWithUrl] = await addDownloadUrls(database, [result.data]);
            return send(response, 201, { resource: resourceWithUrl });
        }

        if (input.action === 'update') {
            if (!validResourceId(input.id)) {
                throw new RequestError(400, 'Choose a valid resource.');
            }

            const resource = validateResource(input);

            if (resource.resource_type === 'file'
                && typeof resource.file_path === 'string'
                && resource.file_path.startsWith(`${account.id}/`)) {
                await verifyUploadedFile(database, resource.file_path);
            } else if (resource.resource_type === 'file') {
                const current = await database.from('academic_resources')
                    .select('file_path')
                    .eq('id', input.id)
                    .maybeSingle();

                if (current.error || current.data?.file_path !== resource.file_path) {
                    throw new RequestError(403, 'Upload a new file before replacing the resource document.');
                }
            }

            const previous = await database.from('academic_resources')
                .select('file_path')
                .eq('id', input.id)
                .maybeSingle();

            if (previous.error || !previous.data) {
                throw new RequestError(404, 'Resource not found.');
            }

            const result = await database.from('academic_resources')
                .update({ ...resource, updated_at: new Date().toISOString() })
                .eq('id', input.id)
                .select(resourceFields)
                .maybeSingle();

            if (result.error || !result.data) {
                throw new RequestError(503, 'The resource could not be updated.');
            }

            const oldPath = previous.data.file_path;
            if (typeof oldPath === 'string' && oldPath !== result.data.file_path) {
                await database.storage.from(bucket).remove([oldPath]);
            }

            const [resourceWithUrl] = await addDownloadUrls(database, [result.data]);
            return send(response, 200, { resource: resourceWithUrl });
        }

        if (input.action === 'delete') {
            if (!validResourceId(input.id)) {
                throw new RequestError(400, 'Choose a valid resource.');
            }

            const previous = await database.from('academic_resources')
                .select('file_path')
                .eq('id', input.id)
                .maybeSingle();

            if (previous.error || !previous.data) {
                throw new RequestError(404, 'Resource not found.');
            }

            const removed = await database.from('academic_resources')
                .delete()
                .eq('id', input.id)
                .select('id')
                .maybeSingle();

            if (removed.error || !removed.data) {
                throw new RequestError(503, 'The resource could not be deleted.');
            }

            if (typeof previous.data.file_path === 'string') {
                await database.storage.from(bucket).remove([previous.data.file_path]);
            }

            return send(response, 200, { success: true });
        }

        throw new RequestError(400, 'Unknown academic resource action.');
    } catch (error) {
        if (error instanceof RequestError) {
            return send(response, error.status, { error: error.message });
        }

        return send(response, 503, {
            error: 'Academic resources could not be processed. Please try again.',
        });
    }
}
