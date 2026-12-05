import { validateStudentName, validateStudentNumber } from './registrationValidation.js';
export const maxRegistrationPhotoBytes = 3 * 1024 * 1024;

export type PersonalDetails = {
    lastName: string;
    firstName: string;
    middleName: string;
    suffix: string;
    studentNumber: string;
};
export type Subject = {
    code: string;
    description: string;
    units: string;
    section: string;
    schedule: string;
    classroom: string;
};
export type AcademicDetails = {
    schoolYearSemester: string;
    courseNumber: string;
    section: string;
    totalUnits: string;
    subjects: Subject[];
};
export type AccountStatus = 'pending' | 'approved' | 'rejected' | 'deactivated';
export type Application = {
    id: string;
    status: AccountStatus;
    version: number;
    personal: PersonalDetails;
    academic: AcademicDetails;
    original: Record<string, unknown>;
    submitted_at: string;
    reviewed_at: string | null;
    review_reason: string | null;
    document_path?: string;
    manual_submission_id?: string | null;
};
type ApplicationStatus = Pick<Application, 'id' | 'version' | 'submitted_at' | 'reviewed_at' | 'review_reason'> & {
    status: Exclude<AccountStatus, 'approved'>;
    personal: Pick<PersonalDetails, 'studentNumber'>;
};
type ApprovedApplication = Application & { status: 'approved' };
export type RegistrationAccount = {
    role: 'STUDENT' | 'ADMIN';
    application: ApplicationStatus | ApprovedApplication | null;
    preferredName?: string;
};
export type RegistrationQueue = {
    applications: Pick<Application, 'id' | 'status' | 'version' | 'personal' | 'submitted_at' | 'reviewed_at' | 'review_reason'>[];
    more: boolean;
};
export function formatRegistrationTimestamp(value?: string | null) {
    const timestamp = value ? Date.parse(value) : NaN;
    return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString() : 'Not recorded';
}
export function validatePersonal(input: unknown, email: string) {
    const source = input && typeof input === 'object' ? input as Record<string, unknown> : {};
    const errors: Partial<Record<keyof PersonalDetails, string>> = {};
    const value = {} as PersonalDetails;
    for (const key of ['lastName', 'firstName', 'middleName', 'suffix'] as const) {
        const raw = source[key];
        if ((key === 'middleName' || key === 'suffix') && (typeof raw === 'string' && !raw.trim() || raw === undefined)) {
            value[key] = '';
            continue;
        }
        const result = validateStudentName(raw);
        value[key] = result.value;
        if (result.error)
            errors[key] = `Enter a valid ${key === 'lastName' ? 'last name' : key === 'firstName' ? 'first name' : key === 'middleName' ? 'middle name' : 'suffix'}.`;
        if (result.value.length > (key === 'suffix' ? 20 : 80))
            errors[key] = `Use no more than ${key === 'suffix' ? 20 : 80} characters.`;
    }
    const number = validateStudentNumber(source.studentNumber, email);
    value.studentNumber = number.value;
    if (number.error)
        errors.studentNumber = number.error;
    return { value, errors, valid: Object.keys(errors).length === 0 };
}
function text(value: unknown, maximum: number, label: string): string {
    // Reject hidden controls instead of silently changing academic evidence.
    // oxlint-disable-next-line no-control-regex
    if (typeof value !== 'string' || value.length > maximum || /[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value))
        throw new Error(`Check ${label} for unsupported characters or text that is too long.`);
    return value.normalize('NFC').trim();
}
export function validateAcademic(input: unknown): AcademicDetails {
    if (!input || typeof input !== 'object')
        throw new Error('Review your academic information.');
    const source = input as Record<string, unknown>;
    const schoolYearSemester = text(source.schoolYearSemester, 40, 'the school year and semester');
    if (!schoolYearSemester)
        throw new Error('Enter the school year and semester shown on your form.');
    const totalUnits = text(source.totalUnits, 8, 'the printed total units');
    if (!totalUnits)
        throw new Error('Enter the total units printed on the form.');
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(totalUnits) || Number(totalUnits) <= 0 || Number(totalUnits) > 60)
        throw new Error('Total units must be greater than 0 and no more than 60.');
    if (!Array.isArray(source.subjects) || source.subjects.length < 1 || source.subjects.length > 40)
        throw new Error('Include between 1 and 40 enrolled subjects.');
    const subjects = source.subjects.map((row: unknown, index) => {
        const label = `Subject ${index + 1}`;
        if (!row || typeof row !== 'object')
            throw new Error(`Check the row for ${label}.`);
        const item = row as Record<string, unknown>;
        const subject: Subject = {
            code: text(item.code, 40, `the code for ${label}`),
            description: text(item.description, 160, `the description for ${label}`),
            units: text(item.units, 8, `the units for ${label}`),
            section: text(item.section, 40, `the section for ${label}`),
            schedule: text(item.schedule, 200, `the schedule for ${label}`),
            classroom: text(item.classroom, 80, `the classroom for ${label}`),
        };
        if (!subject.code) throw new Error(`${label} needs a subject code.`);
        if (!subject.description) throw new Error(`${label} (${subject.code}) needs a description.`);
        if (!/^\d{1,2}(\.\d{1,2})?$/.test(subject.units) || Number(subject.units) > 20)
            throw new Error(`${label} (${subject.code}) needs valid units (0–20).`);
        return subject;
    });
    const sum = subjects.reduce((total, row) => total + Number(row.units), 0);
    if (Math.abs(sum - Number(totalUnits)) > 0.01)
        throw new Error(`Subject units add up to ${sum.toFixed(2)}. The entered total is ${Number(totalUnits).toFixed(2)}. Compare both with the original form.`);
    return { schoolYearSemester, totalUnits, courseNumber: text(source.courseNumber, 40, 'the course number'), section: text(source.section, 40, 'the block or section'), subjects };
}
function registrationResponse(token: string, action?: Record<string, unknown>, signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(65000);
    return fetch('/api/registration', { method: action ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(action ? { 'Content-Type': 'application/json' } : {}) }, body: action ? JSON.stringify(action) : undefined, signal: signal ? AbortSignal.any([signal, timeout]) : timeout, cache: 'no-store' });
}

export class RegistrationRequestError extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

export async function registrationRequest<T>(token: string, action?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    const response = await registrationResponse(token, action, signal);
    let result: T & {
        error?: string;
    };
    try {
        result = await response.json() as T & {
            error?: string;
        };
        if (!result || typeof result !== 'object')
            throw new Error();
    }
    catch {
        throw new Error('The registration service could not be reached. Please try again.');
    }
    if (!response.ok)
        throw new RegistrationRequestError(response.status, typeof result.error === 'string' && result.error || 'The request could not be completed. Please try again.');
    return result;
}

export function registrationQueue(token: string, status: AccountStatus, offset: number, signal: AbortSignal) {
    return registrationRequest<RegistrationQueue>(token, { action: 'queue', status, offset }, signal);
}

export async function readOwnRegistrationDocument(token: string, signal: AbortSignal) {
    const response = await registrationResponse(token, { action: 'read-own-original' }, signal);
    const message = 'Your registration document could not be loaded.';
    if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(result?.error || message);
    }
    const document = await response.blob();
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(document.type) || !document.size)
        throw new Error(message);
    return document;
}
