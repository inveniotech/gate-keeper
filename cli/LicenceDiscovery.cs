// SPDX-License-Identifier: Apache-2.0

namespace InvenioTech.GateKeeper.Cli;

internal static class LicenceDiscovery
{
    internal static (string Name, bool MissingFile) Find(string? flag, Func<string, string?> environment,
        Func<string, bool> fileExists, bool windows)
    {
        if (flag is not null)
        {
            return ("flag", !fileExists(flag));
        }

        if (!string.IsNullOrEmpty(environment("GATEKEEPER_LICENCE")))
        {
            return ("environment-text", false);
        }

        if (environment("GATEKEEPER_LICENCE_FILE") is { Length: > 0 } file)
        {
            return ("environment-file", !fileExists(file));
        }

        var config = environment(windows ? "APPDATA" : "XDG_CONFIG_HOME");
        if (!windows && string.IsNullOrEmpty(config) && environment("HOME") is { Length: > 0 } home)
        {
            config = Path.Combine(home, ".config");
        }

        if (!string.IsNullOrEmpty(config) && fileExists(Path.Combine(config, "gatekeeper", "licence.gklic")))
        {
            return ("config-folder", false);
        }

        // The mounted source has a fixed Unix path. Windows uses its per-user configuration folder.
        return !windows && fileExists("/var/lib/gatekeeper/licence.gklic")
            ? ("mounted-file", false)
            : ("none", false);
    }
}
