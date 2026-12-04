// SPDX-License-Identifier: Apache-2.0

using InvenioTech.Licensing;

namespace InvenioTech.GateKeeper.Tests;

public sealed class LicenceVerifierTests
{
    private static readonly TimeProvider Clock = new FixedClock();

    private static readonly LicenceVerifier Verifier = new(new Dictionary<string, byte[]>
    {
        [LicenceVectorSupport.DevelopmentKeyId] = LicenceVectorSupport.PublicKeyFromSeed(),
    });

    [Theory]
    [InlineData("claims-with-updates.gklic", LicenceState.Licensed)]
    [InlineData("claims-one-time.gklic", LicenceState.Licensed)]
    [InlineData("tampered-payload.gklic", LicenceState.Invalid)]
    [InlineData("tampered-signature.gklic", LicenceState.Invalid)]
    [InlineData("unknown-key.gklic", LicenceState.Invalid)]
    [InlineData("malformed-armour.gklic", LicenceState.Invalid)]
    [InlineData("key-id-mismatch.gklic", LicenceState.Invalid)]
    [InlineData("claims-dates-out-of-order.gklic", LicenceState.Invalid)]
    public void Verify_should_classify_the_committed_token(string vector, LicenceState expected)
    {
        var status = Verifier.Verify(LicenceVectorSupport.ReadVector(vector), Clock);

        status.State.Should().Be(expected);
        (status.Claims is not null).Should().Be(expected == LicenceState.Licensed);
    }

    [Fact]
    public void Verify_should_expose_validated_claims_and_use_the_supplied_clock()
    {
        var token = LicenceVectorSupport.ReadVector("claims-with-updates.gklic")
            .Replace("\n", "\r\n", StringComparison.Ordinal);

        var status = Verifier.Verify(token, Clock);

        status.Claims.Should().Be(new LicenceClaims("gklic-dev-1", "ORG-EXAMPLE-001",
            "RC0000000", new DateOnly(2026, 11, 1), new DateOnly(2027, 11, 1)));
        status.UpdatesLapsed.Should().BeTrue();
        status.Covers(new DateOnly(2027, 11, 1)).Should().BeTrue();
        status.Covers(new DateOnly(2027, 11, 2)).Should().BeFalse();
    }

    [Fact]
    public void Verify_should_report_a_missing_token()
    {
        var status = Verifier.Verify(null, Clock);

        status.State.Should().Be(LicenceState.Unlicensed);
        status.Covers(new DateOnly(2026, 11, 1)).Should().BeFalse();
    }

    [Theory]
    [InlineData("\"schemaVersion\":1", "\"schemaVersion\":2")]
    [InlineData("\"schemaVersion\":1", "\"schemaVersion\":\"1\"")]
    [InlineData("\"product\":\"gatekeeper\"", "\"product\":\"other\"")]
    [InlineData("\"product\":\"gatekeeper\"", "\"extra\":\"gatekeeper\"")]
    [InlineData("\"product\":\"gatekeeper\"", "\"product\":\"gatekeeper\",\"extra\":0")]
    [InlineData("\"product\":\"gatekeeper\"", "\"product\":\"gatekeeper\",\"product\":\"gatekeeper\"")]
    [InlineData("ORG-EXAMPLE-001", "_INVALID")]
    [InlineData("RC0000000", "rc0000000")]
    [InlineData("2026-11-01", "2026-02-30")]
    [InlineData("\"updatesUntil\":\"2027-11-01\"", "\"updatesUntil\":null")]
    [InlineData("ORG-EXAMPLE-001", "\\ud800")]
    public void Verify_should_reject_invalid_claims_even_with_a_valid_signature(string original, string replacement)
    {
        var payload = LicenceVectorSupport.PayloadLine(LicenceVectorSupport.ReadVector("claims-with-updates.gklic"))
            .Replace(original, replacement, StringComparison.Ordinal);

        Verifier.Verify(SignPayload(payload), Clock).State.Should().Be(LicenceState.Invalid);
    }

    [Theory]
    [InlineData(4096, LicenceState.Licensed)]
    [InlineData(4097, LicenceState.Invalid)]
    public void Verify_should_enforce_the_payload_byte_limit(int length, LicenceState expected)
    {
        var payload = LicenceVectorSupport.PayloadLine(LicenceVectorSupport.ReadVector("claims-with-updates.gklic"));

        Verifier.Verify(SignPayload(payload.PadRight(length)), Clock).State.Should().Be(expected);
    }

    [Fact]
    public void Verify_should_reject_a_missing_final_line_feed()
    {
        var token = LicenceVectorSupport.ReadVector("claims-one-time.gklic").TrimEnd('\n', '\r');

        Verifier.Verify(token, Clock).State.Should().Be(LicenceState.Invalid);
    }

    [Fact]
    public void Verify_should_keep_updates_active_on_the_inclusive_end_date()
    {
        var token = LicenceVectorSupport.ReadVector("claims-with-updates.gklic");
        var clock = new FixedClock(1);

        Verifier.Verify(token, clock).UpdatesLapsed.Should().BeFalse();
    }

    [Fact]
    public void Verify_should_use_the_purchase_date_for_a_one_time_licence()
    {
        var status = Verifier.Verify(LicenceVectorSupport.ReadVector("claims-one-time.gklic"), Clock);

        status.UpdatesLapsed.Should().BeFalse();
        status.Covers(new DateOnly(2026, 11, 1)).Should().BeTrue();
        status.Covers(new DateOnly(2026, 11, 2)).Should().BeFalse();
    }

    [Fact]
    public void Verify_should_copy_the_trusted_key_material()
    {
        var publicKey = LicenceVectorSupport.PublicKeyFromSeed();
        var verifier = new LicenceVerifier(new Dictionary<string, byte[]>
        {
            [LicenceVectorSupport.DevelopmentKeyId] = publicKey,
        });
        Array.Clear(publicKey);

        verifier.Verify(LicenceVectorSupport.ReadVector("claims-one-time.gklic"), Clock)
            .State.Should().Be(LicenceState.Licensed);
    }

    private static string SignPayload(string payload)
    {
        var signature = Convert.ToHexStringLower(LicenceVectorSupport.Sign(payload));
        return $"-----BEGIN GATEKEEPER LICENCE-----\nKey-Id: {LicenceVectorSupport.DevelopmentKeyId}\n"
            + $"Signature: {signature}\n{payload}\n-----END GATEKEEPER LICENCE-----\n";
    }

    private sealed class FixedClock(int day = 2) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(2027, 11, day, 0, 0, 0, TimeSpan.Zero);
    }
}
