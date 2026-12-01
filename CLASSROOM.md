# Classroom tracker
Run with Node 24 LTS from the repository root. Start the server with `node classroom.mjs` and open http://localhost:3000. The classroom links to the existing hub and its six code exercises at /guide.

## Teacher setup
In the host's private environment set TEACHER_USERNAME and TEACHER_PASSWORD (12–128 characters). Run `node classroom.mjs --teacher` once against the same DATABASE_PATH as the server. Remove the bootstrap credentials afterwards. Teachers create named classes, then share a class code privately. Students choose usernames and passwords and can join additional classes. Each teacher sees their own classes.

## Home access
Deploy the Node process behind HTTPS. Set PUBLIC_ORIGIN to the exact HTTPS origin, PORT to the host port and DATABASE_PATH to an absolute path on a persistent private volume outside the public web root. Back up this database. Run one instance with persistent SQLite storage. Multiple classes and teachers share this instance. A multi-instance deployment would need a shared database and shared limits. The existing GitHub Pages guide works independently. Link to the classroom service from Pages once its URL is available.

## Optional practice tutor
Set OPENAI_API_KEY privately on the host and optionally OPENAI_MODEL. This enables an authenticated question-and-answer tutor. Only the question and teaching instructions are sent to the provider. Limits are 15 requests per account and 200 per instance per day. Configure provider spending controls before enabling it. Public practice hints continue to work offline.

## Pilot scope
Account progress is recorded in the classroom tracker. The public guide's anonymous browser checklist is separate. Test with fictional accounts before a school rollout. Password recovery, teacher self-service onboarding, class-code rotation and billing are outside this first version. No student records or secret keys belong in GitHub.
