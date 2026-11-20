# Registration and the on-device scanner

New applicants sign in with their RTU Google account and can scan a Registration/Assessment Form locally. The browser checks whether the printed student number matches the number from the institutional email and whether the form shows the BSINFOTECH program code. See the README for model setup and testing. The scanner does not save results, submit an application, or activate an account.

Existing applications retain their status screens and administrator review through the existing server workflow. Historical documents remain subject to private Storage access controls. The earlier manual-registration migration is not required for the scanner. The HTTP endpoint rejects former document submission actions.

Any future change to enrollment and access must use independent trusted evidence. Verify the linked Supabase project before remote inspection and obtain approval before applying any schema change.
