# Contributing

Bug reports, translations and small improvements are welcome. For a new feature, please open an issue first.

- Keep it simple: no third-party packages, nothing loaded from the internet, no bank connection.
- Use invented numbers only, in tests, screenshots and issues. Never attach a real backup.
- Code and comments are English. Comment only what the code cannot say.
- Texts are written in English in the code. Add the translation to every file in `app/lang/`.
- Run the tests listed in the [README](README.md#development).

## Release

1. Update [CHANGELOG.md](CHANGELOG.md).
2. Create a release with a new tag such as `v1.1.0`. The Docker image and the web app are built from it.

The native app in `android/` is not released yet. It is built too as soon as there is a key to sign it. That key must stay the same forever. Without it, nobody can install an update over their app. Create it once, keep a copy of the file and the password in a safe place, and never commit it:

```sh
keytool -genkeypair -keystore budget-key.p12 -alias budget -dname "CN=Not Evil Budget" -keyalg RSA -keysize 4096 -validity 36500
base64 -w 0 budget-key.p12
```

Save the output as the repository secret `ANDROID_KEYSTORE` and the password as `ANDROID_KEYSTORE_PASSWORD`. Without them, a release has no native app.

By contributing you agree that your work is released under the [AGPL-3.0](LICENSE).
