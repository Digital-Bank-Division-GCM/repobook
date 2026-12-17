UPDATE threads SET page = 'iam/' || page WHERE substr(page, 1, 2) <> '__' AND (instr(page, '/') = 0 OR substr(page, 1, 5) = 'docs/');
UPDATE change_requests SET page = 'iam/' || page WHERE substr(page, 1, 2) <> '__' AND (instr(page, '/') = 0 OR substr(page, 1, 5) = 'docs/');
