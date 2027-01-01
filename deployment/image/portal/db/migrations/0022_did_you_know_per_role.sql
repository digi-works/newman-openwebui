-- Round 2 (NU-91): the "Did you know?" bar stays on, but an Admin can turn it off for a role, including Admin itself.
-- Anyone holding a role that has it off doesn't see the bar. Existing roles keep it on.
alter table roles add column show_did_you_know boolean not null default true;
