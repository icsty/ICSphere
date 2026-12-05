# Registration input validation

Student email addresses follow the supplied `202X-XXXXXX@rtu.edu.ph` pattern, where each X is a digit. Email casing and surrounding whitespace are normalized. Student numbers must match the authenticated email prefix. This restriction applies to student registration, not administrator identities.

Names use required last/first names and optional middle name/suffix. Name parts allow 80 characters; suffix allows 20. Normalization preserves legitimate accents, spaces, initials, apostrophes, commas, and hyphens while rejecting markup and hidden controls. Errors use `aria-invalid` and explanatory text.

Academic validation checks bounded text fields, subject rows, numeric units, and unit totals during administrator review. The local scanner checks the RTU form, the BSINFOTECH program identifier, and the printed student number before normal submission. The administrator verifies the original COR independently.

The API verifies sessions against Supabase Auth and administrator roles against persisted account state. Submitted applications enter pending review. Student access requires an approved application and an active student account. Application status and review feedback remain available after rejection or deactivation.
