import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { maxRegistrationPhotoBytes, validateAcademic, validatePersonal } from '../src/lib/registration.ts';
import { RTU_PROGRAM_CODE, validateInstitutionalEmail, validatePreferredName } from '../src/lib/registrationValidation.ts';
export const config = { maxDuration: 60 };
export type RegistrationRequest = IncomingMessage & {
    body?: unknown;
};
const projectUrl = 'https://crzgazzspwarsbjvtfsl.supabase.co';
const bucket = 'registration-documents';
const preferredNameKey = 'icsphere_preferred_name';
const maxReviewRequestBytes = 128 * 1024;
const maxPhotoBase64Length = Math.ceil(maxRegistrationPhotoBytes / 3) * 4;
const maxSubmissionRequestBytes = maxPhotoBase64Length + 16 * 1024;
class RequestError extends Error {
    status: number;
    constructor(status: number, message: string) { super(message); this.status = status; }
}
async function body(request: RegistrationRequest): Promise<Record<string, unknown>> {
    if (Number(request.headers['content-length']) > maxSubmissionRequestBytes)
        throw new RequestError(413, 'The registration request is too large.');
    let value = request.body;
    if (value === undefined) {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of request) {
            size += Buffer.byteLength(chunk);
            if (size > maxSubmissionRequestBytes)
                throw new RequestError(413, 'The registration request is too large.');
            chunks.push(Buffer.from(chunk));
        }
        value = Buffer.concat(chunks);
    }
    if (Buffer.isBuffer(value)) value = value.toString('utf8');
    const size = Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value) ?? '');
    if (size > maxSubmissionRequestBytes)
        throw new RequestError(413, 'The registration request is too large.');
    if (typeof value === 'string') {
        try {
            value = JSON.parse(value);
        }
        catch {
            throw new RequestError(400, 'Invalid request.');
        }
    }
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new RequestError(400, 'Invalid request.');
    const input = value as Record<string, unknown>;
    if (input.action !== 'submit-for-review' && size > maxReviewRequestBytes)
        throw new RequestError(413, 'The registration request is too large.');
    return input;
}

function submissionPhoto(value: unknown) {
    if (typeof value !== 'string') throw new RequestError(400, 'Choose your registration photo.');
    if (value.length > maxPhotoBase64Length)
        throw new RequestError(413, 'Choose a registration photo up to 3 MB for submission.');
    if (value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
        throw new RequestError(400, 'The registration photo could not be read.');
    const bytes = Buffer.from(value, 'base64');
    if (bytes.length < 5 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff
        || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9)
        throw new RequestError(400, 'The registration photo must be a JPEG image.');
    return bytes;
}

function imageContentType(bytes: Buffer) {
    if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
    if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
}

export default async function handler(request: RegistrationRequest, response: ServerResponse) {
    response.setHeader('Cache-Control', 'no-store, private');
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const send = (status: number, result: unknown) => { response.statusCode = status; response.end(JSON.stringify(result)); };
    try {
        if (!['GET', 'POST'].includes(request.method || '')) {
            response.setHeader('Allow', 'GET, POST');
            throw new RequestError(405, 'Method not allowed.');
        }
        const authorization = request.headers.authorization;
        if (!authorization?.startsWith('Bearer ') || authorization.length > 8192)
            throw new RequestError(401, 'Sign in with your RTU account to continue.');
        const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (process.env.SUPABASE_URL !== projectUrl || !secret)
            throw new RequestError(503, 'Registration is temporarily unavailable. Please try again later.');
        const token = authorization.slice(7);
        const globalOptions = { fetch: (input: Parameters<typeof fetch>[0], init?: RequestInit) => fetch(input, { ...init, signal: AbortSignal.timeout(12000) }) };
        const database = createClient(projectUrl, secret, { auth: { persistSession: false, autoRefreshToken: false }, global: globalOptions });
        const { data: identity, error: authError } = await database.auth.getUser(token);
        if (authError || !identity.user?.email || !identity.user.email_confirmed_at)
            throw new RequestError(401, 'Your session could not be verified. Sign in again.');
        const user = identity.user;
        const email = user.email!;
        const { data: account, error: accountError } = await database.from('users').select('id,role,status').eq('auth_user_id', user.id).maybeSingle();
        if (accountError)
            throw new RequestError(503, 'Your account status could not be checked. Please try again.');
        const admin = account?.role === 'ADMIN' && account.status === 'ACTIVE';
        const activeStudent = account?.role === 'STUDENT' && account.status === 'ACTIVE';
        if (!admin && (validateInstitutionalEmail(email).error || !user.identities?.some(item => item.provider === 'google')))
            throw new RequestError(403, 'Use your official RTU student Google account to register.');
        if (request.method === 'GET') {
            const applications = database.from('registration_applications');
            const query = activeStudent
                ? applications.select('id,status,version,personal,submitted_at,reviewed_at,review_reason,academic,original')
                : applications.select('id,status,version,personal,submitted_at,reviewed_at,review_reason');
            const application = await query.eq('auth_user_id', user.id).maybeSingle();
            if (application.error) throw new RequestError(503, 'Registration could not be loaded. Please try again later.');
            const result = application.data;
            const role = admin ? 'ADMIN' : 'STUDENT';
            if (activeStudent && result?.status === 'approved') {
                const preference = validatePreferredName(user.app_metadata?.[preferredNameKey]);
                return send(200, { role, application: result, ...(!preference.error && preference.value ? { preferredName: preference.value } : {}) });
            }
            return send(200, { role, application: result && {
                id: result.id, version: result.version,
                status: result.status === 'approved' ? 'deactivated' : result.status,
                personal: { studentNumber: result.personal?.studentNumber },
                submitted_at: result.submitted_at, reviewed_at: result.reviewed_at, review_reason: result.review_reason,
            } });
        }
        if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] || ''))
            throw new RequestError(415, 'Send a JSON request.');
        const input = await body(request);
        if (input.action === 'update-profile' || input.action === 'read-own-original') {
            if (!activeStudent) throw new RequestError(403, 'An approved student account is required.');
            if (Object.keys(input).some(key => key !== 'action' && !(input.action === 'update-profile' && key === 'preferredName')))
                throw new RequestError(400, 'The profile request contains unsupported fields.');

            const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
            if (!publishableKey) throw new RequestError(503, 'Profile actions are temporarily unavailable.');
            // Check approval as the signed-in student so the existing owner policies apply.
            const student = createClient(projectUrl, publishableKey, { accessToken: async () => token, global: globalOptions });
            const approval = await student.rpc('is_approved_student');
            if (approval.error) throw new RequestError(503, 'Your student access could not be checked. Please try again.');
            if (approval.data !== true) throw new RequestError(403, 'An approved student account is required.');

            if (input.action === 'update-profile') {
                const preference = validatePreferredName(input.preferredName);
                if (preference.error) throw new RequestError(400, preference.error);
                // This presentation preference is never used for identity or authorization.
                const saved = await database.auth.admin.updateUserById(user.id, {
                    app_metadata: { [preferredNameKey]: preference.value || null },
                });
                if (saved.error) throw new RequestError(503, 'Your preferred name could not be saved. Please try again.');
                return send(200, { preferredName: preference.value });
            }

            // Keep the storage path server-side after the student-scoped approval check.
            const application = await database.from('registration_applications').select('document_path')
                .eq('auth_user_id', user.id).eq('status', 'approved').maybeSingle();
            if (application.error) throw new RequestError(503, 'Your registration document could not be loaded.');
            const path = application.data?.document_path;
            if (typeof path !== 'string' || !path.startsWith(`${user.id}/`)
                || !path.split('/').every(segment => /^[\w.-]+$/.test(segment) && segment !== '.' && segment !== '..'))
                throw new RequestError(404, 'Your submitted registration document could not be found.');
            const document = await database.storage.from(bucket).download(path);
            if (document.error || !document.data?.size || document.data.size > maxRegistrationPhotoBytes)
                throw new RequestError(503, 'Your registration document could not be loaded.');
            const bytes = Buffer.from(await document.data.arrayBuffer());
            const contentType = imageContentType(bytes) ?? (bytes.subarray(0, 5).equals(Buffer.from('%PDF-')) ? 'application/pdf' : undefined);
            if (!contentType) throw new RequestError(415, 'This registration document format is unavailable for viewing.');
            response.statusCode = 200;
            response.setHeader('Content-Type', contentType);
            response.setHeader('Content-Disposition', 'attachment');
            return response.end(bytes);
        }
        if (input.action === 'submit-for-review') {
            if (admin || (account && (account.role !== 'STUDENT' || account.status !== 'RESTRICTED')))
                throw new RequestError(403, 'This account cannot submit a registration.');
            if (typeof input.submissionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.submissionId))
                throw new RequestError(400, 'The submission could not be identified.');
            const submissionId = input.submissionId.toLowerCase();
            const institutionalEmail = validateInstitutionalEmail(email).value;
            const personal = validatePersonal(input.personal, institutionalEmail);
            if (!personal.valid) throw new RequestError(400, Object.values(personal.errors)[0] || 'Check your name details.');
            const current = await database.from('registration_applications').select('manual_submission_id,status').eq('auth_user_id', user.id).maybeSingle();
            if (current.error) throw new RequestError(503, 'Registration submission is temporarily unavailable. Please try again.');
            if (current.data?.manual_submission_id === submissionId) return send(200, { status: current.data.status });
            if (current.data && current.data.status !== 'rejected')
                throw new RequestError(409, 'You already have an application. Check your application status.');
            const bytes = submissionPhoto(input.photo);
            // Each attempt owns its upload. A concurrent request can only discard its own unused copy.
            const path = `${user.id}/manual/${randomUUID()}.jpg`;
            const documents = database.storage.from(bucket);
            const upload = await documents.upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
            if (upload.error) throw new RequestError(503, 'The photo could not be uploaded. Try submitting again.');
            const saved = await database.rpc('registration_submit_manual', {
                p_auth: user.id, p_email: institutionalEmail, p_submission: submissionId, p_personal: personal.value, p_path: path,
            });
            // A network failure can hide a committed write. Remove only copies the database definitively declined.
            if (saved.data === false || saved.error?.code === 'P0001' || saved.error?.code === 'PGRST202')
                await documents.remove([path]).catch(() => undefined);
            if (saved.error || typeof saved.data !== 'boolean') {
                if (saved.error?.code === 'P0001') throw new RequestError(409, 'The application status changed. Check your status before submitting again.');
                throw new RequestError(503, 'The submission could not be confirmed. Check your status or try submitting again.');
            }
            return send(200, { status: 'pending' });
        }
        if (input.action === 'screen' || input.action === 'submit' || input.action === 'submit-manual') {
            throw new RequestError(409, 'Start from the registration scanner to submit your form for review.');
        }
        if (['queue', 'detail', 'read-original', 'review'].includes(String(input.action))) {
            if (!admin || !account)
                throw new RequestError(403, 'Administrator access is required.');
            if (input.action === 'queue') {
                if (!['pending', 'approved', 'rejected', 'deactivated'].includes(String(input.status)) || !Number.isInteger(input.offset) || Number(input.offset) < 0 || Number(input.offset) > 100000)
                    throw new RequestError(400, 'Choose a valid application page.');
                const offset = Number(input.offset);
                const result = await database.from('registration_applications').select('id,status,version,personal,submitted_at,reviewed_at,review_reason').eq('status', input.status).order('submitted_at', { ascending: true }).order('id').range(offset, offset + 50);
                if (result.error)
                    throw new RequestError(503, 'Applications could not be loaded.');
                return send(200, { applications: result.data.slice(0, 50), more: result.data.length > 50 });
            }
            if (typeof input.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.id))
                throw new RequestError(400, 'Choose a valid application.');
            if (input.action === 'detail') {
                const result = await database.from('registration_applications').select('*').eq('id', input.id).single();
                if (result.error)
                    throw new RequestError(404, 'Application not found.');
                const document = await database.storage.from(bucket).createSignedUrl(result.data.document_path, 120, { download: true });
                if (document.error)
                    throw new RequestError(503, 'The registration document could not be opened.');
                return send(200, { application: result.data, documentUrl: document.data.signedUrl });
            }
            if (input.action === 'read-original') {
                const result = await database.from('registration_applications').select('document_path,status,version').eq('id', input.id).single();
                if (result.error) throw new RequestError(404, 'Application not found.');
                if (result.data.status !== 'pending' || result.data.version !== input.version)
                    throw new RequestError(409, 'The application changed. Reopen it to read the current form.');
                const document = await database.storage.from(bucket).download(result.data.document_path);
                if (document.error || !document.data?.size || document.data.size > maxRegistrationPhotoBytes)
                    throw new RequestError(503, 'The registration photo could not be loaded.');
                const bytes = Buffer.from(await document.data.arrayBuffer());
                const contentType = imageContentType(bytes);
                if (!contentType) throw new RequestError(415, 'Auto-fill requires a JPEG or PNG registration photo.');
                response.statusCode = 200;
                response.setHeader('Content-Type', contentType);
                return response.end(bytes);
            }
            if (!['approved', 'rejected', 'deactivated'].includes(String(input.decision)) || !Number.isInteger(input.version))
                throw new RequestError(400, 'Choose a valid review decision.');
            const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
            // oxlint-disable-next-line no-control-regex -- Reject hidden control characters in review text.
            if (reason.length > 1000 || /[<>\u0000-\u001f]/u.test(reason) || (input.decision !== 'approved' && reason.length < 5))
                throw new RequestError(400, 'Provide a clear reason (5–1000 characters) for rejection or deactivation.');
            let reviewDetails = {};
            if (input.decision === 'approved') {
                const application = await database.from('registration_applications').select('*').eq('id', input.id).single();
                if (application.error)
                    throw new RequestError(404, 'Application not found.');
                if (application.data.manual_submission_id) {
                    if (input.confirmedAgainstForm !== true)
                        throw new RequestError(400, 'Confirm you checked the details against the original registration form.');
                    const studentNumber = typeof input.corStudentNumber === 'string' ? input.corStudentNumber.trim() : '';
                    const programCode = typeof input.corProgramCode === 'string' ? input.corProgramCode.trim().toUpperCase() : '';
                    if (studentNumber !== application.data.personal.studentNumber || programCode !== RTU_PROGRAM_CODE)
                        throw new RequestError(400, 'Enter the matching student number and BSIT program code printed on the COR.');
                    try {
                        reviewDetails = { p_evidence: { studentNumber, programCode }, p_academic: validateAcademic(input.academic) };
                    } catch (error) {
                        throw new RequestError(400, error instanceof Error ? error.message : 'Check the academic details.');
                    }
                }
                const document = await database.storage.from(bucket).download(application.data.document_path);
                if (document.error || !document.data?.size)
                    throw new RequestError(503, 'Approval requires an accessible original registration document.');
            }
            const result = await database.rpc('registration_review', { p_admin: user.id, p_id: input.id, p_version: input.version, p_decision: input.decision, p_reason: reason || null, ...reviewDetails });
            if (result.error)
                throw new RequestError(409, 'The application changed or cannot receive this decision. Reload it before reviewing again.');
            return send(200, { application: result.data });
        }
        throw new RequestError(400, 'Unknown registration action.');
    }
    catch (error) {
        if (error instanceof RequestError)
            return send(error.status, { error: error.message });
        return send(503, { error: 'Registration could not be completed. Please try again. Your access has not changed.' });
    }
}
