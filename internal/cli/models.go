package cli

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"text/tabwriter"

	"github.com/spf13/cobra"

	"github.com/patrikmichi/ascii-portraitator/internal/models"
)

var unfitForID = regexp.MustCompile(`[^A-Za-z0-9_-]+`)

func newModels() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "models",
		Short: "Manage the folder of your own cutout models",
		Args: func(*cobra.Command, []string) error {
			return usagef("usage: portraitator models add, list or remove")
		},
		RunE: func(*cobra.Command, []string) error { return nil },
	}
	cmd.AddCommand(newModelAdd(), newModelList(), newModelRemove())
	return cmd
}

func newModelAdd() *cobra.Command {
	var model models.Description
	var mean, std []float64
	cmd := &cobra.Command{
		Use:   "add <model.onnx>",
		Short: "Copy an ONNX cutout model into the model folder",
		Args:  exactly(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			if !cmd.Flags().Changed("input-size") {
				return usagef("--input-size is required")
			}
			if len(mean) != 3 || len(std) != 3 {
				return usagef("--mean and --std take three numbers, separated by commas")
			}
			copy(model.Mean[:], mean)
			copy(model.Std[:], std)
			if model.ID == "" {
				base := filepath.Base(args[0])
				model.ID = strings.Trim(unfitForID.ReplaceAllString(strings.TrimSuffix(base, filepath.Ext(base)), "-"), "-_")
			}
			if model.Label == "" {
				model.Label = model.ID
			}
			file, err := os.Open(args[0])
			if err != nil {
				return err
			}
			defer file.Close()
			folder, err := modelFolder()
			if err != nil {
				return err
			}
			if err := folder.Add(model, file); err != nil {
				return err
			}
			fmt.Fprintln(cmd.OutOrStdout(), "added", model.ID)
			return nil
		},
	}
	flags := cmd.Flags()
	flags.StringVar(&model.ID, "id", "", "name to use the model by (default from the file name)")
	flags.StringVar(&model.Label, "label", "", "name to show (default the id)")
	flags.IntVar(&model.InputSize, "input-size", 0, "side of the square image the model takes, in pixels (required)")
	flags.Float64SliceVar(&mean, "mean", []float64{0.5, 0.5, 0.5}, "subtracted from each color channel, scaled to 0 to 1")
	flags.Float64SliceVar(&std, "std", []float64{0.5, 0.5, 0.5}, "each color channel is divided by this")
	flags.StringVar(&model.Output, "output", "", "what the model returns: opacity or logits (default told from its values)")
	return cmd
}

func newModelList() *cobra.Command {
	return &cobra.Command{
		Use:   "list",
		Short: "List the models in the model folder",
		Args:  exactly(0),
		RunE: func(cmd *cobra.Command, _ []string) error {
			folder, err := modelFolder()
			if err != nil {
				return err
			}
			found, broken, err := folder.List()
			if err != nil {
				return err
			}
			for _, err := range broken {
				fmt.Fprintln(cmd.ErrOrStderr(), "left out:", err)
			}
			table := tabwriter.NewWriter(cmd.OutOrStdout(), 0, 0, 2, ' ', 0)
			if len(found) > 0 {
				fmt.Fprintln(table, "ID\tLABEL\tINPUT SIZE\tOUTPUT")
			}
			for _, model := range found {
				output := model.Output
				if output == "" {
					output = "-"
				}
				fmt.Fprintf(table, "%s\t%s\t%d\t%s\n", model.ID, model.Label, model.InputSize, output)
			}
			return table.Flush()
		},
	}
}

func newModelRemove() *cobra.Command {
	return &cobra.Command{
		Use:   "remove <id>",
		Short: "Delete a model from the model folder",
		Args:  exactly(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			folder, err := modelFolder()
			if err != nil {
				return err
			}
			if err := folder.Remove(args[0]); err != nil {
				return err
			}
			fmt.Fprintln(cmd.OutOrStdout(), "removed", args[0])
			return nil
		},
	}
}
