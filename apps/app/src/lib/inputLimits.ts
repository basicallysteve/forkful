// maxLength values for TextInput (lint rule forkful/text-input-max-length, #853).
// Numbers: the DB column is numeric(10,2), so 8 integer digits + "." + 2 decimals = 11 characters.
export const NUMBER_MAX_LENGTH = 11;
// users.username is varchar(255).
export const USERNAME_MAX_LENGTH = 255;
// No API limit on passwords (bcrypt ignores bytes past 72); a conservative cap that stops absurd pastes.
export const PASSWORD_MAX_LENGTH = 128;
// No API limit on search text; matches the 100-character cap on the web waitlist field.
export const SEARCH_MAX_LENGTH = 100;
