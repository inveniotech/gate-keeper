// SPDX-License-Identifier: Apache-2.0

using System.Text;
using System.Text.Json;
using InvenioTech.GateKeeper.Signing;

namespace InvenioTech.Licensing;

/// <summary>Verifies version 1 licence tokens offline against an explicitly trusted key set.</summary>
public sealed class LicenceVerifier
{
    private const int MaxPayloadBytes = 4096;
    private const string Begin = "-----BEGIN GATEKEEPER LICENCE-----";
    private const string End = "-----END GATEKEEPER LICENCE-----";
    private const string KeyHeader = "Key-Id: ";
    private const string SignatureHeader = "Signature: ";
    private const int SignatureHexLength = 128;
    private static readonly int MaxArmourLength =
        MaxPayloadBytes + 38 + SignatureHexLength + 10
        + Begin.Length + End.Length + KeyHeader.Length + SignatureHeader.Length;

    private static readonly UTF8Encoding Utf8 = new(false, true);

    private readonly Dictionary<string, byte[]> publicKeys;

    /// <summary>Initialises the verifier with trusted version 1 key identifiers and 32-byte Ed25519 public keys.</summary>
    /// <exception cref="ArgumentException">A key identifier or public key is invalid.</exception>
    public LicenceVerifier(IReadOnlyDictionary<string, byte[]> trustedPublicKeys)
    {
        ArgumentNullException.ThrowIfNull(trustedPublicKeys);
        publicKeys = new Dictionary<string, byte[]>(trustedPublicKeys.Count, StringComparer.Ordinal);
        foreach (var (id, key) in trustedPublicKeys)
        {
            if (!IsKeyId(id) || key is not { Length: 32 })
            {
                throw new ArgumentException("Each trusted licence key needs a valid identifier and a 32-byte public key.",
                    nameof(trustedPublicKeys));
            }

            publicKeys.Add(id, (byte[])key.Clone());
        }
    }

    /// <summary>Verifies token text and evaluates updates lapse against the supplied UTC clock.</summary>
    /// <remarks>Malformed, unknown-key and unauthenticated inputs return an invalid result.</remarks>
    public LicenceStatus Verify(string? licenceText, TimeProvider clock)
    {
        ArgumentNullException.ThrowIfNull(clock);
        if (string.IsNullOrEmpty(licenceText))
        {
            return new LicenceStatus(LicenceState.Unlicensed, null, false, "No licence was supplied.");
        }

        if (!TryReadArmour(licenceText, out var keyId, out var signature, out var payload))
        {
            return Invalid("The licence format is invalid. Supply an intact version 1 licence.");
        }

        if (!publicKeys.TryGetValue(keyId, out var publicKey))
        {
            return Invalid("The licence uses an unknown signing key. Check that the licence and verifier are current.");
        }

        if (!SignatureVerifiers.Default.Verify(publicKey, payload, signature))
        {
            return Invalid("The licence signature could not be verified. Supply an intact licence from the issuer.");
        }

        var claims = ReadClaims(payload, keyId);
        if (claims is null)
        {
            return Invalid("The signed licence claims are invalid. Request a replacement licence from the issuer.");
        }

        var updatesLapsed = claims.UpdatesUntil is { } endDate
            && endDate < DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
        return new LicenceStatus(LicenceState.Licensed, claims, updatesLapsed, null);
    }

    private static LicenceStatus Invalid(string message) => new(LicenceState.Invalid, null, false, message);

    private static bool TryReadArmour(string text, out string keyId, out byte[] signature, out byte[] payload)
    {
        keyId = string.Empty;
        signature = [];
        payload = [];
        if (text.Length > MaxArmourLength || !text.EndsWith('\n'))
        {
            return false;
        }

        var lines = text.Split('\n');
        if (lines.Length != 6)
        {
            return false;
        }

        for (var index = 0; index < 5; index++)
        {
            if (lines[index].EndsWith('\r'))
            {
                lines[index] = lines[index][..^1];
            }
        }

        if (lines[0] != Begin || lines[4] != End
            || !lines[1].StartsWith(KeyHeader, StringComparison.Ordinal)
            || !lines[2].StartsWith(SignatureHeader, StringComparison.Ordinal)
            || !lines[3].StartsWith('{') || lines[3].Contains('\r'))
        {
            return false;
        }

        keyId = lines[1][KeyHeader.Length..];
        var signatureHex = lines[2][SignatureHeader.Length..];
        if (!IsKeyId(keyId) || signatureHex.Length != SignatureHexLength
            || !signatureHex.All(IsLowerHex))
        {
            return false;
        }

        try
        {
            payload = Utf8.GetBytes(lines[3]);
        }
        catch (EncoderFallbackException)
        {
            return false;
        }

        signature = Convert.FromHexString(signatureHex);
        return payload.Length <= MaxPayloadBytes;
    }

    private static LicenceClaims? ReadClaims(byte[] payload, string headerKeyId)
    {
        try
        {
            using var document = JsonDocument.Parse(payload, new JsonDocumentOptions
            {
                AllowDuplicateProperties = false,
                MaxDepth = 2,
            });
            var root = document.RootElement;
            if (!root.TryGetProperty("schemaVersion", out var version)
                || version.ValueKind != JsonValueKind.Number || !version.TryGetInt32(out var schemaVersion)
                || schemaVersion != 1 || ReadString(root, "product") != "gatekeeper"
                || ReadString(root, "keyId") != headerKeyId
                || ReadString(root, "orgId") is not { } orgId || !IsIdentifier(orgId, 64, IsAsciiAlphanumeric, IsOrgIdCharacter)
                || ReadString(root, "cacRegistrationNumber") is not { } registration
                || !IsIdentifier(registration, 32, IsUpperOrDigit, IsRegistrationCharacter)
                || !TryReadDate(ReadString(root, "purchasedOn"), out var purchasedOn))
            {
                return null;
            }

            DateOnly? updatesUntil = null;
            if (root.TryGetProperty("updatesUntil", out var updates))
            {
                if (updates.ValueKind != JsonValueKind.String
                    || !TryReadDate(updates.GetString(), out var endDate) || endDate < purchasedOn)
                {
                    return null;
                }

                updatesUntil = endDate;
            }

            var expectedCount = updatesUntil.HasValue ? 7 : 6;
            return root.GetPropertyCount() == expectedCount
                ? new LicenceClaims(headerKeyId, orgId, registration, purchasedOn, updatesUntil)
                : null;
        }
        catch (JsonException)
        {
            return null;
        }
        catch (InvalidOperationException)
        {
            // JSON strings can contain invalid escaped Unicode even when the signed bytes are valid UTF-8.
            return null;
        }
    }

    private static string? ReadString(JsonElement root, string name) =>
        root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;

    private static bool TryReadDate(string? value, out DateOnly date)
    {
        date = default;
        if (value is not { Length: 10 } || value[4] != '-' || value[7] != '-'
            || !TryReadNumber(value.AsSpan(0, 4), out var year) || year == 0
            || !TryReadNumber(value.AsSpan(5, 2), out var month) || month is < 1 or > 12
            || !TryReadNumber(value.AsSpan(8, 2), out var day)
            || day < 1 || day > DateTime.DaysInMonth(year, month))
        {
            return false;
        }

        date = new DateOnly(year, month, day);
        return true;
    }

    private static bool TryReadNumber(ReadOnlySpan<char> value, out int number)
    {
        number = 0;
        foreach (var character in value)
        {
            if (!char.IsAsciiDigit(character))
            {
                return false;
            }

            number = number * 10 + character - '0';
        }

        return true;
    }

    private static bool IsLowerHex(char value) => value is >= '0' and <= '9' or >= 'a' and <= 'f';

    private static bool IsKeyId(string value) =>
        value.StartsWith("gklic-", StringComparison.Ordinal)
        && IsIdentifier(value.AsSpan(6), 32, IsLowerOrDigit, IsKeyIdCharacter);

    private static bool IsIdentifier(ReadOnlySpan<char> value, int maxLength,
        Func<char, bool> isInitial, Func<char, bool> isAllowed)
    {
        if (value.IsEmpty || value.Length > maxLength || !isInitial(value[0]))
        {
            return false;
        }

        foreach (var character in value[1..])
        {
            if (!isAllowed(character))
            {
                return false;
            }
        }

        return true;
    }

    private static bool IsLowerOrDigit(char value) => char.IsAsciiLetterLower(value) || char.IsAsciiDigit(value);

    private static bool IsUpperOrDigit(char value) => char.IsAsciiLetterUpper(value) || char.IsAsciiDigit(value);

    private static bool IsAsciiAlphanumeric(char value) => char.IsAsciiLetterOrDigit(value);

    private static bool IsKeyIdCharacter(char value) => value == '-' || IsLowerOrDigit(value);

    private static bool IsRegistrationCharacter(char value) => value == '-' || IsUpperOrDigit(value);

    private static bool IsOrgIdCharacter(char value) => value is '.' or '_' or '-' || IsAsciiAlphanumeric(value);
}
