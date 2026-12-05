// SPDX-License-Identifier: Apache-2.0

#:project ../../../src/Engine/InvenioTech.GateKeeper.Engine.csproj

using System.Text;
using System.Text.Json;
using InvenioTech.GateKeeper.Engine;

if (args.Length != 3)
{
    Console.Error.WriteLine("Supply the candidate directory, raw signature file and rehearsal public-key record.");
    return 2;
}

try
{
    var directory = args[0];
    using var record = JsonDocument.Parse(File.ReadAllBytes(args[2]));
    var key = record.RootElement;
    var keyId = key.GetProperty("keyId").GetString();
    if (string.IsNullOrEmpty(keyId) || !System.Text.RegularExpressions.Regex.IsMatch(keyId, @"\A[A-Za-z0-9][A-Za-z0-9._-]*\z")
        || key.GetProperty("algorithm").GetString() != "Ed25519"
        || key.GetProperty("purpose").GetString() != "pack-signing")
    {
        throw new InvalidDataException();
    }

    var publicKey = Convert.FromHexString(key.GetProperty("publicKeyHex").GetString() ?? string.Empty);
    if (publicKey.Length != 32)
    {
        throw new InvalidDataException();
    }

    var payload = new UTF8Encoding(false, true).GetString(File.ReadAllBytes(Path.Combine(directory, "manifest.payload.json")));
    if (payload.Contains('\r') || payload.Contains('\n'))
    {
        throw new InvalidDataException();
    }

    var armour = "-----BEGIN GATE-KEEPER RULE PACK MANIFEST-----\n"
        + $"Key-Id: {keyId}\n{payload}\n"
        + "-----END GATE-KEEPER RULE PACK MANIFEST-----\n";
    var input = new SignedPackInput(
        "signing rehearsal",
        File.ReadAllBytes(Path.Combine(directory, "pack.json")),
        armour,
        File.ReadAllBytes(args[1]));
    var loaded = PackLoader.Load([input], [], new RehearsalCatalogue(keyId, publicKey), BundledPacksOnlyPolicy.Instance);
    var pack = loaded.Packs.Single();
    Console.WriteLine($"Verified {pack.Id} {pack.Version} ({loaded.Rules.Count} rules) with {keyId}.");
    return 0;
}
catch (Exception error) when (error is IOException or InvalidDataException or UnauthorizedAccessException or FormatException
    or InvalidOperationException or KeyNotFoundException or JsonException or DecoderFallbackException)
{
    Console.Error.WriteLine("Rehearsal verification failed. Check the candidate files, public-key record and raw signature.");
    return 2;
}
catch (EngineToolException error)
{
    Console.Error.WriteLine(error.Message);
    return 2;
}

file sealed class RehearsalCatalogue(string expectedKeyId, byte[] expectedPublicKey) : IPackKeyCatalogue
{
    public bool TryGetPackSigningKey(string keyId, out byte[] publicKey)
    {
        var match = string.Equals(keyId, expectedKeyId, StringComparison.Ordinal);
        publicKey = match ? [.. expectedPublicKey] : [];
        return match;
    }

    public bool TryGetWatermarkKey(string keyId, out byte[] publicKey)
    {
        publicKey = [];
        return false;
    }
}
