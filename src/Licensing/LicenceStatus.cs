// SPDX-License-Identifier: Apache-2.0

namespace InvenioTech.Licensing;

/// <summary>Outcome of standalone licence verification.</summary>
public enum LicenceState
{
    /// <summary>No licence text was supplied.</summary>
    Unlicensed,

    /// <summary>The signature and claims are valid.</summary>
    Licensed,

    /// <summary>The verifier could not authenticate or accept the token.</summary>
    Invalid,
}

/// <summary>The verified identity and date claims of a version 1 licence.</summary>
/// <param name="KeyId">Identifier of the signing key.</param>
/// <param name="OrgId">Opaque identifier of the licensed entity.</param>
/// <param name="CacRegistrationNumber">Corporate Affairs Commission registration number.</param>
/// <param name="PurchasedOn">Civil date of the purchase.</param>
/// <param name="UpdatesUntil">Last civil date of the updates plan, if present.</param>
public sealed record LicenceClaims(
    string KeyId, string OrgId, string CacRegistrationNumber, DateOnly PurchasedOn, DateOnly? UpdatesUntil);

/// <summary>Reports verification without exposing the unverified token.</summary>
public sealed class LicenceStatus
{
    internal LicenceStatus(LicenceState state, LicenceClaims? claims, bool updatesLapsed, string? message)
    {
        State = state;
        Claims = claims;
        UpdatesLapsed = updatesLapsed;
        Message = message;
    }

    /// <summary>Gets the outcome of token verification.</summary>
    public LicenceState State { get; }

    /// <summary>Gets the claims after successful signature and claim validation.</summary>
    public LicenceClaims? Claims { get; }

    /// <summary>Gets whether the updates plan ended before the current UTC date.</summary>
    public bool UpdatesLapsed { get; }

    /// <summary>Gets a diagnostic for an unlicensed or invalid result, if applicable.</summary>
    public string? Message { get; }

    /// <summary>Checks whether a release date falls within the licence's inclusive coverage window.</summary>
    public bool Covers(DateOnly releasedOn) =>
        Claims is { } claims && releasedOn <= (claims.UpdatesUntil ?? claims.PurchasedOn);
}
