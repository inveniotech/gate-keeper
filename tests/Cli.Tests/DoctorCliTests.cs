// SPDX-License-Identifier: Apache-2.0

using InvenioTech.GateKeeper.Cli;

namespace InvenioTech.GateKeeper.Cli.Tests;

public sealed class DoctorCliTests
{
    [Fact]
    public async Task Doctor_Should_CheckInstallationWithoutScanningSource_When_ConfigurationAndLocalPackAreValid()
    {
        using var repo = new CliRepository();
        File.WriteAllText(Path.Combine(repo.Root, "source.txt"), "marker");
        var result = await repo.Run("doctor", "--evaluated-on", "2026-11-01");
        result.Code.Should().Be(0, result.Errors);
        result.Output.Should().Contain("configuration: valid").And.Contain("local.example: unsigned local pack; valid")
            .And.Contain("output: writable");
        result.Output.Should().NotContain("source.txt").And.NotContain("local.token").And.NotContain("marker");
        Directory.EnumerateFiles(Path.Combine(repo.Root, ".gatekeeper"), "*.tmp").Should().BeEmpty();
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Doctor_Should_ReportAnExplicitLicenceSource_When_APathIsSupplied(bool exists)
    {
        using var repo = new CliRepository();
        var path = Path.Combine(repo.Root, "synthetic.gklic");
        if (exists)
            await File.WriteAllTextAsync(path, "synthetic licence material");

        var result = await repo.Run("doctor", "--evaluated-on", "2026-11-01", "--licence", path);

        result.Code.Should().Be(0, result.Errors);
        result.Output.Should().Contain("licence source: flag").And.NotContain(path).And.NotContain("synthetic licence material");
        if (exists)
            result.Errors.Should().NotContain("The licence file could not be found.");
        else
            result.Errors.Should().Contain("The licence file could not be found.").And.NotContain(path);
    }

    [Theory]
    [InlineData("flag", "text", "file", true, "flag", true)]
    [InlineData(null, "text", "file", true, "environment-text", false)]
    [InlineData(null, "", "file", true, "environment-file", true)]
    [InlineData(null, null, null, true, "config-folder", false)]
    [InlineData(null, null, null, false, "mounted-file", false)]
    public void Discovery_Should_UseTheFirstApplicableSource_When_SourcesOverlap(
        string? flag, string? text, string? file, bool configExists, string expectedSource, bool expectedMissing)
    {
        var environment = new Dictionary<string, string?>(StringComparer.Ordinal)
        {
            ["GATEKEEPER_LICENCE"] = text,
            ["GATEKEEPER_LICENCE_FILE"] = file,
            ["XDG_CONFIG_HOME"] = "config",
        };
        var configFile = Path.Combine("config", "gatekeeper", "licence.gklic");
        var result = LicenceDiscovery.Find(flag, key => environment.GetValueOrDefault(key),
            path => path == "/var/lib/gatekeeper/licence.gklic" || (configExists && path == configFile),
            windows: false);

        result.Should().Be((expectedSource, expectedMissing));
    }

    [Theory]
    [InlineData(true, "APPDATA", "config", "config")]
    [InlineData(false, "HOME", "user", "user/.config")]
    public void Discovery_Should_FindTheUserConfigurationFile_When_ThePlatformDefaultIsUsed(
        bool windows, string variable, string value, string config)
    {
        var configFile = Path.Combine(config.Replace('/', Path.DirectorySeparatorChar), "gatekeeper", "licence.gklic");
        var result = LicenceDiscovery.Find(null, key => key == variable ? value : null,
            path => path == configFile, windows);

        result.Should().Be(("config-folder", false));
    }

    [Fact]
    public void Discovery_Should_ReportNone_When_NoSourceApplies()
    {
        var result = LicenceDiscovery.Find(null, _ => null, _ => false, windows: false);
        result.Should().Be(("none", false));
    }

    [Fact]
    public async Task Doctor_Should_ContinueIndependentChecks_When_ConfigurationIsInvalid()
    {
        using var repo = new CliRepository();
        File.WriteAllText(Path.Combine(repo.Root, ".gatekeeper", "gatekeeper.toml"), "schemaVersion = 9\n");
        var result = await repo.Run("doctor");
        result.Code.Should().Be(2);
        result.Output.Should().Contain("configuration: invalid").And.Contain("git:").And.Contain("output: writable");
        result.Errors.Should().Contain("schemaVersion");
    }

    [Fact]
    public async Task Doctor_Should_ReportAnUnwritableOutput_When_ThePathIsAFile()
    {
        using var repo = new CliRepository();
        File.WriteAllText(Path.Combine(repo.Root, "output.txt"), "synthetic");
        var result = await repo.Run("doctor", "--output", "output.txt");
        result.Code.Should().Be(2);
        result.Errors.Should().Contain("output").And.Contain("permissions");
    }

    [Theory]
    [InlineData("../outside")]
    [InlineData("/outside")]
    public async Task Doctor_Should_RejectOutputOutsideTheRepository_When_TraversalIsRequested(string path)
    {
        using var repo = new CliRepository();
        var result = await repo.Run("doctor", "--output", path);
        result.Code.Should().Be(2);
        result.Errors.Should().Contain("repository-relative");
    }
}
