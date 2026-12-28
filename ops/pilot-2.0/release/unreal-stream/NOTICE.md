# Pixel Streaming preview

The browser library and signalling runtime use Epic Games PixelStreamingInfrastructure
UE5.8, commit 3dd2ae8cf07862e4ac488eefe8d709ae15c6d60a. The upstream project is
MIT-licensed, see LICENSE-Epic.txt. The runtime archive includes the licenses of
its npm dependencies. Exact dependency versions and integrity hashes are recorded
in runtime-package-lock.json. The application uses Unreal Engine 5.9 with this
5.8 infrastructure in an explicitly tested preview configuration. Epic recommends
matching infrastructure and engine versions, so repeat the stream test when updating.

The local player shell is Aetherion code. Unreal renders the screen and receives
input through Pixel Streaming 2. A single streamed Unreal instance has a single
shared display and input context.
