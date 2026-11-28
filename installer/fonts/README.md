# Optional SF Pro component

The project owner supplied `SF-Pro.dmg`. Only the eight unmodified SF Pro Text faces used by the theme were extracted: Light, Semibold, Bold, Heavy, and their italic variants. The DMG, macOS installer, other families, and extraction utilities are not bundled in the executable.

`SF-Pro-License.rtf` is the original English license from the supplied package. SF Pro belongs to Apple and is not licensed under the project's MIT license. Public redistribution requires appropriate authorization; the owner's stated authorization still needs verification before publication.

The installer embeds these fonts in its compressed payload. Selecting the component copies them into `chrome/golden-gate/content/fonts/` in the chosen Firefox profile and replaces that installation's font-face stylesheet with profile-local URLs. No Windows Fonts files or registry keys are modified. Unselected installations do not extract the font component.
